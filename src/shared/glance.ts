/**
 * The glance: does anything need the user? Pure rules shared by the popup, the background worker and the
 * prototype, so all three give the same answer. No AI and no network here.
 */
import type { I18n } from "../i18n/index.ts";
import type { GlanceContext, Message, NotifyMode, Sender } from "./types.ts";

export type GlanceReason = "always" | "correspondent" | "starred" | "important";

export interface GlanceResult {
  needs: boolean;
  reason?: GlanceReason;
}

type GlanceMessage = Pick<Message, "from" | "unread" | "automated" | "bulk" | "filed" | "to" | "important">;

export const EMPTY_GLANCE: GlanceContext = { self: [], sent: {}, starred: {}, always: [], never: [] };

const NOT_NEEDED: GlanceResult = { needs: false };

export const senderKey = (sender: Pick<Sender, "email">): string => sender.email.trim().toLowerCase();

const GMAIL_DOMAINS = ["gmail.com", "googlemail.com"];

/** The mailbox an address delivers to: "+tag" is ignored, and so are dots at Gmail's own domains. */
export function mailbox(address: string): string {
  const [, user, domain] = address.trim().toLowerCase().match(/^(.+)@([^@]+)$/) ?? [];
  if (!user) return address.trim().toLowerCase();
  const name = user.replace(/(?<=.)\+.*$/, "");
  return GMAIL_DOMAINS.includes(domain) ? `${name.replaceAll(".", "")}@gmail.com` : `${name}@${domain}`;
}

/** Rules 1–3: unread, from a person, and sent to the user directly. Only these senders are worth a lookup. */
export function isDirectFromPerson(message: GlanceMessage, context: GlanceContext): boolean {
  if (message.unread === false || message.automated || message.bulk) return false;
  const own = new Set(context.self.map(mailbox));
  return !own.has(mailbox(message.from.email)) && Boolean(message.to?.some((address) => own.has(mailbox(address))));
}

/**
 * A message needs the user when a person wrote to them directly and they know the sender (wrote to them or
 * starred their mail before) or Gmail marked it important. The user's own sender choices come first.
 */
export function needsYou(message: GlanceMessage, context: GlanceContext): GlanceResult {
  if (message.unread === false) return NOT_NEEDED;
  const from = senderKey(message.from);
  if (context.never.includes(from)) return NOT_NEEDED;
  if (context.always.includes(from)) return { needs: true, reason: "always" };
  if (!isDirectFromPerson(message, context)) return NOT_NEEDED;
  if (context.sent[from]) return { needs: true, reason: "correspondent" };
  if (context.starred[from]) return { needs: true, reason: "starred" };
  // Gmail marks much of what it files under Updates important; only knowing the sender tells a reply from a receipt.
  if (message.important && !message.filed) return { needs: true, reason: "important" };
  return NOT_NEEDED;
}

/** Senders of direct mail from people whose history is not known yet, and which lookup each still needs. */
export function pendingLookups(messages: GlanceMessage[], context: GlanceContext): { sent: string[]; starred: string[] } {
  const direct = [...new Set(messages.filter((m) => isDirectFromPerson(m, context)).map((m) => senderKey(m.from)))]
    .filter((address) => !context.always.includes(address) && !context.never.includes(address));
  return {
    sent: direct.filter((address) => context.sent[address] === undefined),
    starred: direct.filter((address) => context.sent[address] === false && context.starred[address] === undefined),
  };
}

/** False while a sender's history is still being looked up, so the verdict could still change. */
export function isSettled(messages: GlanceMessage[], context: GlanceContext): boolean {
  const pending = pendingLookups(messages, context);
  return !pending.sent.length && !pending.starred.length;
}

/**
 * Whether a new message may notify and chime under the Notifications setting. Quiet hours and the account's
 * switch are checked by the caller. While a sender's history is unknown (a lookup failed), "needs" lets direct
 * mail from a person through, unless Gmail filed it away: a later check can't notify it, so missing it would be silent.
 */
export function shouldNotify(message: GlanceMessage, mode: NotifyMode, context: GlanceContext): boolean {
  switch (mode) {
    case "off":
      return false;
    case "all":
      return true;
    case "people":
      return !message.automated;
    case "needs":
      return isSettled([message], context) ? needsYou(message, context).needs : isDirectFromPerson(message, context) && !message.filed;
  }
}

/** "Dana" from "Dana Okafor", "Stripe" from "Stripe <receipts@stripe.com>", "dana" from a bare address. */
export function firstName(sender: Sender): string {
  const name = sender.name && sender.name !== sender.email ? sender.name : sender.email.split("@")[0];
  return name.trim().split(/\s+/)[0] || sender.email;
}

export function reasonText(i18n: I18n, reason: GlanceReason, sender: Sender): string {
  return i18n.t(`glance.reason.${reason}`, { name: firstName(sender) });
}

export function verdictText(i18n: I18n, count: number): string {
  return count ? i18n.t("glance.needsYou", { count }) : i18n.t("glance.nothingNeedsYou");
}

export function othersText(i18n: I18n, count: number): string {
  return i18n.t("glance.othersCanWait", { count });
}

/** Needs-you messages the badge still counts: not yet seen in the popup. */
export function unseenNeeds<T extends GlanceMessage & Pick<Message, "id">>(messages: T[], context: GlanceContext, glanced: string[]): T[] {
  return messages.filter((m) => !glanced.includes(m.id) && needsYou(m, context).needs);
}

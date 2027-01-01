/**
 * The glance: does anything need the user? Pure rules shared by the popup, the background worker and the
 * prototype, so all three give the same answer. No AI and no network here.
 */
import type { I18n } from "../i18n/index.ts";
import { cueIn, hasCode } from "./cues.ts";
import type { GlanceContext, Message, NotifyMode, Sender } from "./types.ts";

/** The kinds of mail that need the user, by Assist's sorting. */
export const NEEDED_KINDS = ["person", "todo", "change", "result", "risk"] as const;
/** Every kind Assist may answer with. It only sorts; whether a kind needs the user is decided here, so the same kind always ends the same way. */
export const MAIL_KINDS = [...NEEDED_KINDS, "done", "other"] as const;

export type JudgedReason = (typeof NEEDED_KINDS)[number];
export type MailKind = (typeof MAIL_KINDS)[number];

export type GlanceReason = "always" | "code" | "correspondent" | "starred" | "reply" | "important" | "action" | JudgedReason;

/** What Assist said about one message. */
export interface Judgement {
  kind: MailKind;
  /** One line about what the message asks; only when it needs the user. */
  ask?: string;
}

export interface GlanceResult {
  needs: boolean;
  reason?: GlanceReason;
}

type GlanceMessage = Pick<Message, "from" | "subject" | "snippet" | "receivedAt" | "unread" | "automated" | "bulk" | "filed" | "promotion" | "to" | "important"
  | "reply" | "autoReply">;

export const EMPTY_GLANCE: GlanceContext = { self: [], sent: {}, starred: {}, always: [], never: [], exclusionsReady: false };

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

const isOwn = (message: GlanceMessage, context: GlanceContext): boolean =>
  context.self.some((address) => mailbox(address) === mailbox(message.from.email));

/** Unread, written by a person, and sent to the user directly. Only these senders are worth a lookup. */
export function isDirectFromPerson(message: GlanceMessage, context: GlanceContext): boolean {
  if (message.unread === false || message.automated || message.bulk || message.autoReply || isOwn(message, context)) return false;
  const own = new Set(context.self.map(mailbox));
  return Boolean(message.to?.some((address) => own.has(mailbox(address))));
}

/**
 * A message needs the user when it says so itself (a code still good to use, something to confirm), or when a
 * person wrote to them directly and they know the sender, it answers a conversation, or Gmail marked it important.
 * Sure signs only: what this misses, Assist can add. The user's own sender choices come first.
 */
export function needsYou(message: GlanceMessage, context: GlanceContext, now = Date.now()): GlanceResult {
  if (message.unread === false) return NOT_NEEDED;
  const from = senderKey(message.from);
  if (context.never.includes(from)) return NOT_NEEDED;
  if (context.always.includes(from)) return { needs: true, reason: "always" };
  if (message.autoReply || isOwn(message, context)) return NOT_NEEDED;
  const cue = cueIn(message, now);
  // A confirmation takes precedence over a sender or importance reason that Assist can overrule.
  if (cue) return { needs: true, reason: cue };
  if (isDirectFromPerson(message, context)) {
    if (context.sent[from]) return { needs: true, reason: "correspondent" };
    if (context.starred[from]) return { needs: true, reason: "starred" };
    // Gmail marks much of what it files under Updates important, and ticket systems thread their notices.
    if (message.reply && !message.filed) return { needs: true, reason: "reply" };
    if (message.important && !message.filed) return { needs: true, reason: "important" };
  }
  return NOT_NEEDED;
}

/**
 * Whether Assist may be asked about a message. Not when the answer is already known (read mail, the user's own,
 * automatic replies, senders marked "Doesn't need me"), and never when it holds a sign-in code.
 */
export function isJudgeable(message: GlanceMessage, context: GlanceContext): boolean {
  return message.unread !== false && !message.autoReply && !isOwn(message, context)
    && !context.never.includes(senderKey(message.from)) && !hasCode(message);
}

/** Gmail filed it under Promotions and no person sent it to the user directly: not worth asking Assist about. */
export const isPromotion = (message: GlanceMessage, context: GlanceContext): boolean =>
  Boolean(message.promotion) && !isDirectFromPerson(message, context);

const isNeededKind = (kind: MailKind): kind is JudgedReason => NEEDED_KINDS.some((needed) => needed === kind);

/** Reasons Assist can't overrule, so nothing written inside an email can hide mail from someone the user knows or something to confirm. */
const FIRM: ReadonlySet<GlanceReason> = new Set(["always", "code", "correspondent", "starred", "reply", "action"]);

/**
 * From an address the user wrote to once, filed by Gmail outside Primary, and not an answer. Offices send their
 * announcements and receipts this way, often without any mass-mail header, while people's own mail lands in Primary.
 */
const isOfficeNotice = (message: GlanceMessage, reason: GlanceReason): boolean =>
  reason === "correspondent" && Boolean(message.filed) && !message.reply;

const isFirm = (message: GlanceMessage, reason: GlanceReason | undefined): boolean =>
  reason !== undefined && FIRM.has(reason) && !isOfficeNotice(message, reason);

/** The rule on this device, then Assist's judgement: it can add any message, and drop those put forward only by Gmail's importance mark or as an office's notice. */
export function withJudgement(message: GlanceMessage, context: GlanceContext, now: number, judgement: Judgement | undefined): GlanceResult {
  const local = needsYou(message, context, now);
  if (!judgement || !isJudgeable(message, context) || isFirm(message, local.reason)) return local;
  return isNeededKind(judgement.kind) ? { needs: true, reason: local.reason ?? judgement.kind } : NOT_NEEDED;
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
export function shouldNotify(message: GlanceMessage, mode: NotifyMode, context: GlanceContext, now = Date.now()): boolean {
  switch (mode) {
    case "off":
      return false;
    case "all":
      return true;
    case "people":
      return !message.automated;
    case "needs":
      return needsYou(message, context, now).needs
        || (!isSettled([message], context) && isDirectFromPerson(message, context) && !message.filed);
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

/** `sure`: every unread message was judged. The rule alone misses mail, so without that the wording promises less. */
export function verdictText(i18n: I18n, count: number, sure: boolean): string {
  if (count) return i18n.t("glance.needsYou", { count });
  return i18n.t(sure ? "glance.nothingNeedsYou" : "glance.nothingClear");
}

export function othersText(i18n: I18n, count: number, sure: boolean): string {
  return i18n.t(sure ? "glance.othersCanWait" : "glance.othersUnread", { count });
}

/** Needs-you messages the badge still counts: not yet seen in the popup. */
export function unseenNeeds<T extends GlanceMessage & Pick<Message, "id">>(messages: T[], context: GlanceContext, glanced: string[]): T[] {
  return messages.filter((m) => !glanced.includes(m.id) && needsYou(m, context).needs);
}

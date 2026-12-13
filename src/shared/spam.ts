/**
 * Mail in spam that may be for the user. Pure rules shared by the background worker, the popup and the prototype.
 * No AI and no network here. How far Gmail trusts a sender never hides a message on its own: small senders whose
 * mail is badly set up are exactly the ones that land in spam.
 */
import type { SpamMatch, SpamReason, SpamTrust } from "./types.ts";

/** What the rule reads from a message in spam. */
export interface SpamCandidate {
  from: { name: string; email: string };
  to: string[];
  subject: string;
  snippet: string;
  automated: boolean;
  /** It has list or bulk mail headers. Gmail's categories don't count: they also hold mail written by hand. */
  bulk: boolean;
  /** The Authentication-Results headers, topmost first. */
  authResults: string[];
}

export interface SpamContext {
  /** The account's own addresses, lowercased. */
  self: string[];
  /** Senders set to "Doesn't need me". */
  never: string[];
  /** Whether the user has written to this sender before. */
  contact: boolean;
}

const GMAIL_SERVER = "mx.google.com";

const addressOf = (candidate: Pick<SpamCandidate, "from">): string => candidate.from.email.trim().toLowerCase();
export const domainOf = (email: string): string => email.trim().toLowerCase().split("@").at(-1) ?? "";

/** Splits on semicolons outside comments. Quoted text is dropped first, since the sender can write anything there. */
function resultParts(header: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const char of header.replace(/"(?:[^"\\]|\\.)*"/g, "")) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);
    if (char === ";" && depth === 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

const uncommented = (part: string): string => part.replace(/\([^)]*\)/g, " ");
const property = (part: string, name: string): string =>
  (uncommented(part).match(new RegExp(`\\b${name.replace(".", "\\.")}=([^\\s;]+)`, "i"))?.[1] ?? "").toLowerCase();

const within = (domain: string, parent: string): boolean => domain === parent || domain.endsWith("." + parent);
const aligned = (a: string, b: string): boolean => Boolean(a && b) && (within(a, b) || within(b, a));

/**
 * What Gmail's own check says about the domain in From. Only the topmost header counts, and only if Gmail wrote it:
 * the sender can write the ones below.
 */
export function senderTrust(authResults: string[], email: string): SpamTrust {
  const [server, ...parts] = resultParts(authResults[0] ?? "");
  if (server?.split(/\s/)[0].toLowerCase() !== GMAIL_SERVER) return "unconfirmed";
  const domain = domainOf(email);
  const results = (method: string) => parts.filter((part) => part.toLowerCase().startsWith(method + "="));
  const passed = (part: string) => /^\w+=pass\b/i.test(part);

  const dmarc = results("dmarc");
  if (dmarc.length) {
    if (dmarc.every((part) => passed(part) && aligned(domain, property(part, "header.from")))) return "confirmed";
    const enforced = dmarc.some((part) => /^dmarc=fail\b/i.test(part) && /\bp=(quarantine|reject)\b/i.test(part));
    return enforced ? "failed" : "unconfirmed";
  }
  // Many small domains publish no DMARC policy: SPF or DKIM for the same domain says as much.
  const spf = results("spf").some((part) => passed(part) && aligned(domain, domainOf(property(part, "smtp.mailfrom"))));
  const dkim = results("dkim").some((part) => passed(part)
    && (aligned(domain, domainOf(property(part, "header.i"))) || aligned(domain, property(part, "header.d"))));
  return spf || dkim ? "confirmed" : "unconfirmed";
}

/** Clear on their own. */
const INTERVIEW = [
  /\binterview(s|ing)?\b/i,
  /\b(online|technical|coding|skills?|take[- ]home|hiring|candidate|intern(ship)?)\s+(assessment|test|challenge)\b/i,
  /面试|笔试|测评|复试/,
];
/** Only with a word for what was applied to, since loan and prize scams write about applications too. */
const APPLICATION = /\byour application\b|(你|您)的(申请|报名)/i;
const APPLIED_TO = /\b(role|position|intern(ship)?|job|club|team|program(me)?|fellowship|scholarship|candidate|recruit(er|ing|ment)?|board)\b|职位|岗位|实习|社团|项目|奖学金|招聘/i;

export function isInterviewMail({ subject, snippet }: Pick<SpamCandidate, "subject" | "snippet">): boolean {
  const text = subject + "\n" + snippet;
  return INTERVIEW.some((phrase) => phrase.test(text)) || (APPLICATION.test(text) && APPLIED_TO.test(text));
}

/** Sent to the user and not as bulk mail. Anything else never matches, so its sender needs no lookup. */
export function isPersonalSpam(candidate: SpamCandidate, { self, never }: Pick<SpamContext, "self" | "never">): boolean {
  const from = addressOf(candidate);
  return !candidate.bulk && !self.includes(from) && !never.includes(from) && candidate.to.some((address) => self.includes(address));
}

export function matchSpam(candidate: SpamCandidate, context: SpamContext): { reason: SpamReason; trust: SpamTrust } | null {
  if (!isPersonalSpam(candidate, context)) return null;
  const trust = senderTrust(candidate.authResults, candidate.from.email);
  if (context.contact) return { reason: "contact", trust };
  if (candidate.automated || !isInterviewMail(candidate) || trust === "failed") return null;
  return { reason: "interview", trust };
}

export type SpamNote = "stranger" | "unconfirmed" | "failed";

/** What the user should know about the sender before trusting the message. */
export function spamNotes({ reason, trust }: Pick<SpamMatch, "reason" | "trust">): SpamNote[] {
  return [...(reason === "interview" ? ["stranger" as const] : []), ...(trust === "confirmed" ? [] : [trust])];
}

/** When each account's spam was last told about. Times only. */
export interface SpamSeen {
  /** Arrival time of the newest spam checked. */
  newest: number;
  /** When a sender the user has never written to last caused a notification. */
  strangerAt?: number;
}

const DAY_MS = 86_400_000;

/**
 * New matches to notify about: every contact, and one sender a day who is not a contact. Nothing on an account's
 * first check, so turning the check on never floods notifications, and never a sender that failed its domain's policy.
 */
export function spamToNotify(matches: SpamMatch[], seen: SpamSeen | undefined, now: number): SpamMatch[] {
  if (!seen) return [];
  const fresh = matches.filter((m) => m.receivedAt > seen.newest && m.trust !== "failed").sort((a, b) => b.receivedAt - a.receivedAt);
  const stranger = now - (seen.strangerAt ?? 0) >= DAY_MS ? fresh.find((m) => m.reason === "interview") : undefined;
  return fresh.filter((m) => m.reason === "contact" || m === stranger);
}

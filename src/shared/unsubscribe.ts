/** Unsubscribing from marketing mail without leaving the popup. Pure rules; no network here. */
import { hasCode } from "./cues.ts";
import type { Message, OneClick } from "./types.ts";

const MAX_SUBJECT = 500;
const MAX_BODY = 2000;
const ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
/** Names that never belong to a sender's public website. */
const LOCAL_HOST = /(^|\.)(localhost|local|internal|lan|home|arpa)$/;

/** A public https address. The sender picks it, so it must not reach into the user's own network. */
function publicPage(target: string): string | null {
  try {
    const url = new URL(target);
    const host = url.hostname.replace(/\.$/, "");
    const isAddress = host.startsWith("[") || /^[\d.]+$/.test(host);
    const isPublic = url.protocol === "https:" && !url.username && !url.password && host.includes(".") && !isAddress && !LOCAL_HOST.test(host);
    return isPublic ? url.href : null;
  } catch {
    return null;
  }
}

/** "mailto:off@list.example?subject=stop" as one message to one address. Other fields (cc, bcc) are ignored. */
function unsubscribeMail(target: string): OneClick | null {
  const [, address, query = ""] = target.match(/^mailto:([^?]*)(?:\?(.*))?$/is) ?? [];
  if (!address) return null;
  try {
    const fields = new Map(query.split("&").map((field) => {
      const [name, ...value] = field.split("=");
      return [name.toLowerCase(), decodeURIComponent(value.join("="))] as const;
    }));
    const to = decodeURIComponent(address).trim();
    const subject = (fields.get("subject") ?? "").replace(/\s+/g, " ").trim() || "unsubscribe";
    const body = fields.get("body")?.trim() ?? "";
    if (!ADDRESS.test(to) || subject.length > MAX_SUBJECT || body.length > MAX_BODY) return null;
    return { kind: "mail", to, subject, body };
  } catch {
    return null;
  }
}

/**
 * How to unsubscribe in one step, from the List-Unsubscribe and List-Unsubscribe-Post headers: a request to the
 * sender's site when it says it takes one (RFC 8058), otherwise an email. Nothing when only a web page is offered.
 */
export function oneClickFrom(list = "", post = ""): OneClick | undefined {
  const targets = [...list.matchAll(/<([^>]+)>/g)].map((match) => match[1].trim());
  if (/^\s*List-Unsubscribe=One-Click\s*$/i.test(post)) {
    const url = targets.map(publicPage).find(Boolean);
    if (url) return { kind: "post", url };
  }
  return targets.map(unsubscribeMail).find((mail) => mail !== null) ?? undefined;
}

/**
 * Mail sent to sell or promote: Gmail filed it under Promotions, or the sender takes one-click requests, which Gmail
 * and Yahoo ask of marketing mail. Conversations and sign-in codes never count.
 */
export function isMarketing(message: Pick<Message, "unsubscribe" | "oneClick" | "promotion" | "reply" | "subject" | "snippet" | "bulk" | "receivedAt">): boolean {
  return Boolean(message.unsubscribe) && !message.reply && !hasCode(message)
    && (Boolean(message.promotion) || message.oneClick?.kind === "post");
}

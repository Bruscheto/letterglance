/** Gmail REST calls shared by the popup and the background worker (so nothing here may need the DOM at load). */
import { htmlToParagraphs, safeHref, textToParagraphs } from "./body.ts";
import { RECONNECT_MESSAGE, accountToken, forgetAccountToken } from "./auth.ts";
import { withSignature } from "../shared/signature.ts";
import type { Attachment, Message, MessageBody } from "../shared/types.ts";

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me/";
const REQUEST_TIMEOUT_MS = 15_000;
const CHROME_TIMEOUT_MS = 10_000;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
export const INBOX_PAGE_SIZE = 10;
const PRIMARY = "primary";

/** An error from Gmail's API, carrying the HTTP status so callers can tell "no access" from "try again". */
export class GmailError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function withDeadline<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

let pendingChromeToken: Promise<string> | undefined;

function chromeToken(): Promise<string> {
  pendingChromeToken ??= withDeadline(
    chrome.identity.getAuthToken({ interactive: false }).then(({ token }) => {
      if (!token) throw new Error("Chrome sign-in: no token was returned.");
      return token;
    }, (error: Error) => {
      throw new Error("Chrome sign-in: " + error.message);
    }),
    CHROME_TIMEOUT_MS, "Chrome took too long to check your Google sign-in.",
  ).finally(() => {
    pendingChromeToken = undefined;
  });
  return pendingChromeToken;
}

const tokenFor = async (account: string): Promise<string> => (account === PRIMARY ? chromeToken() : (await accountToken(account)).token);

export async function gmail<T>(path: string, options: RequestInit = {}, account = PRIMARY): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await tokenFor(account);
    options.signal?.throwIfAborted();
    // A caller's signal cancels requests nobody waits for anymore (a search that was typed over).
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    let response: Response;
    try {
      response = await fetch(BASE + path, {
        ...options, signal, cache: "no-store",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (timeout.aborted) throw new Error("Gmail took too long to respond. Retry the inbox.");
      throw error;
    }
    // Some calls (batchModify) answer with an empty body.
    if (response.ok) {
      const text = await response.text();
      return (text ? JSON.parse(text) : undefined) as T;
    }
    if (response.status === UNAUTHORIZED && attempt === 0) {
      // A token can be revoked before it expires: drop it once and fetch a fresh one.
      if (account === PRIMARY) {
        await withDeadline(chrome.identity.removeCachedAuthToken({ token }), CHROME_TIMEOUT_MS, "Chrome could not refresh your Google sign-in.");
      } else {
        await forgetAccountToken(account);
      }
      continue;
    }
    if (response.status === UNAUTHORIZED && account !== PRIMARY) throw new Error(RECONNECT_MESSAGE);
    throw new GmailError(response.status === FORBIDDEN
      ? "Gmail access was denied. Check the Gmail API and consent settings in your Google Cloud project."
      : "Gmail could not complete the request. Please try again.", response.status);
  }
  throw new Error(RECONNECT_MESSAGE);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

// The background worker has no DOMParser, so fall back to the entities Gmail snippets actually use.
export function decodeEntities(text: string): string {
  if (typeof DOMParser !== "undefined") return new DOMParser().parseFromString(text, "text/html").documentElement.textContent || "";
  return text.replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (match, code: string) => {
    const named = ENTITIES[code.toLowerCase()];
    if (named) return named;
    if (code[0] === "#") return String.fromCodePoint(code[1] === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
    return match;
  });
}

const AUTOMATED = /no-?reply|notifications?@|updates?@|news(letter)?@|mailer|orders?@|billing@|receipts?@/i;

/** A rough "not from a person" check, used for the From people badge and notification modes. */
export function isAutomated(email = ""): boolean {
  return AUTOMATED.test(email);
}

export function parseFrom(value = ""): Message["from"] {
  const match = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (match) return { name: match[1].trim() || match[2], email: match[2] };
  return { name: value.trim() || "Unknown sender", email: value.trim() };
}

interface Label { messagesUnread?: number; messagesTotal?: number }
interface MessageRef { id: string; threadId: string }
interface Header { name: string; value: string }
interface MessagePart { mimeType?: string; filename?: string; body?: { data?: string; size?: number }; parts?: MessagePart[]; headers?: Header[] }
interface RawMessage { threadId: string; internalDate: string; snippet?: string; labelIds?: string[]; payload?: MessagePart }

export interface Counts { unread: number; total: number }
export interface LoadedMessage extends Message { unread: boolean }
export interface Inbox { email: string; total: number; messages: LoadedMessage[] }

/** Unread and total counts for the inbox. Works with the gmail.labels scope alone. */
export async function loadCounts(account = PRIMARY): Promise<Counts> {
  const inbox = await gmail<Label>("labels/INBOX", {}, account);
  return { unread: inbox.messagesUnread || 0, total: inbox.messagesTotal || 0 };
}

export async function listIds(params: string, account: string, max: number, signal?: AbortSignal): Promise<MessageRef[]> {
  const page = await gmail<{ messages?: MessageRef[] }>(`messages?${params}&maxResults=${max}`, { signal }, account);
  return page.messages || [];
}

export function listUnread(account = PRIMARY, max = INBOX_PAGE_SIZE): Promise<MessageRef[]> {
  return listIds("labelIds=INBOX&labelIds=UNREAD", account, max);
}

/** "<mailto:a@b>, <https://…>": the web link wins, since it works without sending mail. */
export function parseUnsubscribe(value = ""): string | undefined {
  const targets = [...value.matchAll(/<([^>]+)>/g)].map((m) => safeHref(m[1])).filter((href): href is string => Boolean(href));
  return targets.find((href) => href.startsWith("https:")) ?? targets.find((href) => href.startsWith("mailto:"));
}

const METADATA_HEADERS = ["Subject", "From", "To", "Reply-To", "Message-ID", "References", "List-Unsubscribe", "List-Id"]
  .map((name) => "metadataHeaders=" + name).join("&");

/** Gmail's tabs other than Primary: mail filed there is never personal mail to the user. */
const BULK_CATEGORIES = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES", "CATEGORY_FORUMS"];

/** "Dana <dana@x.com>, b@y.com" → ["dana@x.com", "b@y.com"], lowercased. */
export function parseAddresses(value = ""): string[] {
  return [...value.matchAll(/<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+)/g)]
    .map((match) => (match[1] ?? match[2]).toLowerCase());
}

export async function loadMessage(id: string, account = PRIMARY, signal?: AbortSignal): Promise<LoadedMessage> {
  const item = await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=metadata&${METADATA_HEADERS}`, { signal }, account);
  const header = (name: string) => item.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value;
  const labels = item.labelIds || [];
  const from = parseFrom(header("from"));
  const unsubscribe = parseUnsubscribe(header("list-unsubscribe"));
  return {
    id, threadId: item.threadId, accountId: account,
    subject: header("subject") || "(No subject)",
    from,
    snippet: decodeEntities(item.snippet || ""),
    receivedAt: Number(item.internalDate),
    unread: labels.includes("UNREAD"),
    starred: labels.includes("STARRED"),
    automated: isAutomated(from.email),
    to: parseAddresses(header("to")),
    bulk: Boolean(unsubscribe || header("list-id") || labels.some((l) => BULK_CATEGORIES.includes(l))),
    important: labels.includes("IMPORTANT"),
    unsubscribe,
    replyTo: header("reply-to"),
    rfcId: header("message-id"),
    references: header("references"),
  };
}

/** A list of mail, and the same list narrowed to unread: two id-only calls that tell read from unread without fetching details. */
export interface ListQuery {
  params: string;
  unreadParams: string;
}

export const STARRED_QUERY: ListQuery = { params: "labelIds=STARRED", unreadParams: "labelIds=STARRED&labelIds=UNREAD" };
export const searchQuery = (query: string): ListQuery => ({
  params: "q=" + encodeURIComponent(query),
  unreadParams: "q=" + encodeURIComponent(`(${query}) is:unread`),
});
export const knownKey = (accountId: string, id: string): string => accountId + "\n" + id;

/**
 * Starred mail, or mail matching a Gmail search, read or not, newest first. Sender and subject never change, so
 * messages in `known` (keyed by knownKey) are not fetched again; their read state comes from the unread list.
 */
export async function loadList(query: ListQuery, account = PRIMARY, known: Map<string, Message> = new Map(),
  max = INBOX_PAGE_SIZE, signal?: AbortSignal): Promise<LoadedMessage[]> {
  const [refs, unreadRefs] = await Promise.all([listIds(query.params, account, max, signal), listIds(query.unreadParams, account, max, signal)]);
  // Gmail lists newest first, so any unread message among the newest `max` is also among the newest `max` unread.
  const unread = new Set(unreadRefs.map((r) => r.id));
  return Promise.all(refs.map(({ id }) => {
    const hit = known.get(knownKey(account, id));
    return hit ? { ...hit, accountId: account, unread: unread.has(id) } : loadMessage(id, account, signal);
  }));
}

/** An added account's id is its address; the Chrome account's address can change with the browser sign-in. */
async function profileAddress(account: string): Promise<string> {
  if (account !== PRIMARY) return account;
  return (await gmail<{ emailAddress: string }>("profile", {}, account)).emailAddress;
}

/** A message's sender, subject and snippet never change, so only ids missing from `known` are fetched. */
export async function loadInbox(account = PRIMARY, known: { messages: Message[] } | null = null, max = INBOX_PAGE_SIZE): Promise<Inbox> {
  const [email, counts, refs] = await Promise.all([profileAddress(account), loadCounts(account), listUnread(account, max)]);
  const cached = new Map((known?.messages ?? []).map((m) => [m.id, m]));
  // Listed messages carry the UNREAD label, so a cached copy is unread too.
  const messages = await Promise.all(refs.map(({ id }) => {
    const hit = cached.get(id);
    return hit ? { ...hit, unread: true } : loadMessage(id, account);
  }));
  return { email, total: counts.unread, messages };
}

function decodeBase64Url(data: string): string {
  const binary = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

function findPart(part: MessagePart | undefined, type: string): MessagePart | null {
  if (!part) return null;
  if (part.mimeType === type && part.body?.data) return part;
  for (const child of part.parts || []) {
    const found = findPart(child, type);
    if (found) return found;
  }
  return null;
}

function findAttachments(part: MessagePart | undefined): Attachment[] {
  if (!part) return [];
  const own = part.filename ? [{ name: part.filename, size: part.body?.size }] : [];
  return [...own, ...(part.parts || []).flatMap(findAttachments)];
}

/** The message as paragraphs; HTML is preferred because it keeps link text ("Verify your email") and layout. */
export async function loadBody(id: string, account = PRIMARY): Promise<MessageBody> {
  const item = await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=full`, {}, account);
  const attachments = findAttachments(item.payload);
  const html = findPart(item.payload, "text/html");
  if (html?.body?.data) {
    const paragraphs = htmlToParagraphs(decodeBase64Url(html.body.data));
    if (paragraphs.length) return { paragraphs, attachments };
  }
  const plain = findPart(item.payload, "text/plain");
  return { paragraphs: textToParagraphs(plain?.body?.data ? decodeBase64Url(plain.body.data) : decodeEntities(item.snippet || "")), attachments };
}

function modify(id: string, body: { addLabelIds?: string[]; removeLabelIds?: string[] }, account: string): Promise<unknown> {
  return gmail(`messages/${encodeURIComponent(id)}/modify`, { method: "POST", body: JSON.stringify(body) }, account);
}

export function changeRead(id: string, read: boolean, account = PRIMARY): Promise<unknown> {
  return modify(id, read ? { removeLabelIds: ["UNREAD"] } : { addLabelIds: ["UNREAD"] }, account);
}

export function changeArchived(id: string, archived: boolean, account = PRIMARY): Promise<unknown> {
  return modify(id, archived ? { removeLabelIds: ["INBOX"] } : { addLabelIds: ["INBOX"] }, account);
}

export function changeStarred(id: string, starred: boolean, account = PRIMARY): Promise<unknown> {
  return modify(id, starred ? { addLabelIds: ["STARRED"] } : { removeLabelIds: ["STARRED"] }, account);
}

const base64 = (text: string): string => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(""));
const encodeBase64Url = (text: string): string => base64(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const isAscii = (value: string): boolean => /^[\x20-\x7e]*$/.test(value);
const oneLine = (value: string): string => value.replace(/[\r\n]+/g, " ").trim();
const encodeWord = (value: string): string => (isAscii(value) ? value : `=?UTF-8?B?${base64(value)}?=`);

function formatAddress(value: string): string {
  const { name, email } = parseFrom(value);
  if (!name || name === email) return oneLine(email);
  const display = isAscii(name) ? `"${name.replace(/["\\]/g, "")}"` : encodeWord(name);
  return `${oneLine(display)} <${oneLine(email)}>`;
}

/** The RFC 2822 reply, threaded under the original through In-Reply-To and References, ending with the signature. */
export function replyMime(message: Message, text: string, from: string, signature = ""): string {
  const subject = /^re:/i.test(message.subject) ? message.subject : "Re: " + message.subject;
  const to = formatAddress(message.replyTo || `${message.from.name} <${message.from.email}>`);
  const references = [message.references, message.rfcId].filter(Boolean).join(" ");
  const headers = [
    from && `From: ${oneLine(from)}`,
    `To: ${to}`,
    `Subject: ${encodeWord(oneLine(subject))}`,
    message.rfcId && `In-Reply-To: ${oneLine(message.rfcId)}`,
    references && `References: ${oneLine(references)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  const body = base64(withSignature(text, signature).replace(/\r?\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n");
  return headers.join("\r\n") + "\r\n\r\n" + body;
}

export function sendReply(message: Message, text: string, from: string, signature = ""): Promise<unknown> {
  const raw = encodeBase64Url(replyMime(message, text, from, signature));
  return gmail("messages/send", { method: "POST", body: JSON.stringify({ raw, threadId: message.threadId }) }, message.accountId);
}

/** Saves the reply as a draft in its thread, so it waits in Gmail rather than in the popup. Resolves to the draft id. */
export async function createReplyDraft(message: Message, text: string, from: string, signature = ""): Promise<string> {
  const raw = encodeBase64Url(replyMime(message, text, from, signature));
  const draft = await gmail<{ id?: string }>("drafts", { method: "POST", body: JSON.stringify({ message: { raw, threadId: message.threadId } }) },
    message.accountId);
  if (!draft?.id) throw new Error("Gmail could not save the reply. Please try again.");
  return draft.id;
}

const decodeBase64 = (data: string): string =>
  new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));

/**
 * The text of a reply Letterglance wrote with replyMime: a single base64 text/plain body. Line breaks come back as
 * "\n", and the last `signatureChars` characters (the signature replyMime appended) are left out.
 */
export function replyTextFromMime(mime: string, signatureChars = 0): string {
  const split = mime.indexOf("\r\n\r\n");
  if (split < 0) throw new Error("Gmail returned a draft Letterglance can't read.");
  const text = decodeBase64(mime.slice(split + 4)).replace(/\r\n/g, "\n");
  return signatureChars > 0 ? text.slice(0, Math.max(0, text.length - signatureChars)) : text;
}

/** The typed text of a waiting reply's draft, read back from Gmail. */
export async function readDraftText(draftId: string, account = PRIMARY, signatureChars = 0): Promise<string> {
  const draft = await gmail<{ message?: { raw?: string } }>("drafts/" + encodeURIComponent(draftId) + "?format=raw", {}, account);
  const raw = draft?.message?.raw;
  if (!raw) throw new Error("Gmail returned a draft Letterglance can't read.");
  return replyTextFromMime(decodeBase64Url(raw), signatureChars);
}

export function sendDraft(draftId: string, account = PRIMARY): Promise<unknown> {
  return gmail("drafts/send", { method: "POST", body: JSON.stringify({ id: draftId }) }, account);
}

export function deleteDraft(draftId: string, account = PRIMARY): Promise<unknown> {
  return gmail("drafts/" + encodeURIComponent(draftId), { method: "DELETE" }, account);
}

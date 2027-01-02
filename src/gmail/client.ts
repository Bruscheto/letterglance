/** Gmail REST calls shared by the popup and the background worker (so nothing here may need the DOM at load). */
import { knownKey } from "../shared/messageKey.ts";
import { BODY_LIMIT, htmlToBody, textToBody } from "./body.ts";
import type { BodyText } from "./body.ts";
import { PICTURE_TYPE, contentId } from "./pictures.ts";
import { safeHref } from "./links.ts";
import { accountToken, forgetAccountToken } from "./auth.ts";
import { LocalizedError, ReconnectError } from "../shared/errors.ts";
import type { MessageKey } from "../i18n/index.ts";
import { LIST_SIZE } from "../shared/model.ts";
import { parseAddressList, replyTarget } from "../shared/recipients.ts";
import { withSignature } from "../shared/signature.ts";
import { senderTrust } from "../shared/spam.ts";
import { oneClickFrom } from "../shared/unsubscribe.ts";
import type { Attachment, Message, MessageBody, OneClick, PictureAttachment, ReplyTarget, Sender } from "../shared/types.ts";

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me/";
const REQUEST_TIMEOUT_MS = 15_000;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;
export const INBOX_PAGE_SIZE = 10;
/** Unread listed per inbox, by the popup and the worker alike: deep enough that a burst of newsletters can't bury mail that needs the user. */
export const INBOX_SCAN_SIZE = 50;
/** Gmail also limits how many requests one user has open at once. */
const DETAIL_BATCH = 10;
/** Waits before asking again after a rate limit or a server error, plus up to a second at random, as Gmail's guide asks. */
const RETRY_DELAYS_MS = [1000, 2000];
const RETRY_JITTER_MS = 1000;
/** Waits before each look at whether a reply went out after all. */
const SENT_CHECK_DELAYS_MS = [1000, 2000, 4000];
/** Gmail answers 403 for these too, which says nothing about access. */
const RATE_LIMIT_REASONS = ["rateLimitExceeded", "userRateLimitExceeded"];
const DAILY_LIMIT_REASON = "dailyLimitExceeded";

/** An error from Gmail's API, carrying the HTTP status so callers can tell "no access" from "try again". */
export class GmailError extends LocalizedError {
  readonly status: number;
  /** Gmail named this reason in its answer, if it gave one. */
  readonly reason?: string;
  constructor(key: MessageKey, status: number, reason?: string) {
    super(key);
    this.status = status;
    this.reason = reason;
  }

  /** Gmail refused because of a usage limit, whatever status it chose. */
  get limited(): boolean {
    return this.status === TOO_MANY_REQUESTS
      || (this.status === FORBIDDEN && [...RATE_LIMIT_REASONS, DAILY_LIMIT_REASON].includes(this.reason ?? ""));
  }

  /** The account may not read this at all: asking again won't help. */
  get denied(): boolean {
    return this.status === FORBIDDEN && !this.limited;
  }
}

async function errorFrom(response: Response): Promise<GmailError> {
  const body = (await response.json().catch(() => null)) as { error?: { errors?: { reason?: string }[] } } | null;
  const error = new GmailError("errors.gmailFailed", response.status, body?.error?.errors?.[0]?.reason);
  return error.denied ? new GmailError("errors.gmailDenied", error.status, error.reason) : error;
}

const canRetry = (error: GmailError): boolean =>
  error.status >= SERVER_ERROR || (error.limited && error.reason !== DAILY_LIMIT_REASON);

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls Gmail. Reads that hit a rate limit or a server error are tried again; changes are not, since they may have gone through. */
export async function gmail<T>(path: string, options: RequestInit, account: string): Promise<T> {
  let isRenewed = false;
  let retries = 0;
  for (;;) {
    const { token } = await accountToken(account);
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
      if (timeout.aborted) throw new LocalizedError("errors.gmailSlow");
      // The browser's own words for this ("Failed to fetch") are English only and say nothing of use.
      throw new LocalizedError("errors.gmailUnreachable");
    }
    // Some calls (batchModify) answer with an empty body.
    if (response.ok) {
      const text = await response.text();
      return (text ? JSON.parse(text) : undefined) as T;
    }
    if (response.status === UNAUTHORIZED) {
      if (isRenewed) throw new ReconnectError();
      // A token can be revoked before it expires: drop it once and fetch a fresh one.
      isRenewed = true;
      await forgetAccountToken(account);
      continue;
    }
    const error = await errorFrom(response);
    if (options.method || !canRetry(error) || retries === RETRY_DELAYS_MS.length) throw error;
    await wait(RETRY_DELAYS_MS[retries++] + Math.random() * RETRY_JITTER_MS);
  }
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

const AUTOMATED = /(no|do[-_.]?not)[-_.]?reply|notifications?@|updates?@|news(letter)?@|mailer|orders?@|billing@|receipts?@/i;

/** A rough "not from a person" check, used for the From people badge and notification modes. */
export function isAutomated(email = ""): boolean {
  return AUTOMATED.test(email);
}

/** What a message without a subject shows. It isn't part of the message, so a reply leaves it out. */
export const NO_SUBJECT = "(No subject)";

export function parseFrom(value = ""): Message["from"] {
  const match = value.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (match) return { name: match[1].trim() || match[2], email: match[2] };
  // Names with quotes or angle brackets of their own, or a name in parentheses after the address.
  const [sender] = parseAddressList(value);
  if (sender) return sender;
  return { name: value.trim() || "Unknown sender", email: value.trim() };
}

interface Label { messagesUnread?: number; messagesTotal?: number }
interface MessageRef { id: string; threadId: string }
interface Header { name: string; value: string }
interface MessagePart { mimeType?: string; filename?: string; body?: { data?: string; size?: number; attachmentId?: string }; parts?: MessagePart[]; headers?: Header[] }
interface RawMessage { threadId: string; internalDate: string; snippet?: string; labelIds?: string[]; payload?: MessagePart }

export interface Counts { unread: number; total: number }
export interface LoadedMessage extends Message { unread: boolean }
export interface Inbox { email: string; total: number; messages: LoadedMessage[] }

/** Unread and total counts for the inbox. Works with the gmail.labels scope alone. */
export async function loadCounts(account: string): Promise<Counts> {
  const inbox = await gmail<Label>("labels/INBOX", {}, account);
  return { unread: inbox.messagesUnread || 0, total: inbox.messagesTotal || 0 };
}

export async function listIds(params: string, account: string, max: number, signal?: AbortSignal): Promise<MessageRef[]> {
  const page = await gmail<{ messages?: MessageRef[] }>(`messages?${params}&maxResults=${max}`, { signal }, account);
  return page.messages || [];
}

const UNREAD_PARAMS = "labelIds=INBOX&labelIds=UNREAD";

export function listUnread(account: string, max = INBOX_SCAN_SIZE): Promise<MessageRef[]> {
  return listIds(UNREAD_PARAMS, account, max);
}

/** "<mailto:a@b>, <https://…>": the web link wins, since it works without sending mail. */
export function parseUnsubscribe(value = ""): string | undefined {
  const targets = [...value.matchAll(/<([^>]+)>/g)].map((m) => safeHref(m[1])).filter((href): href is string => Boolean(href));
  return targets.find((href) => href.startsWith("https:")) ?? targets.find((href) => href.startsWith("mailto:"));
}

const METADATA_HEADERS = ["Subject", "From", "To", "Cc", "Reply-To", "Message-ID", "References", "In-Reply-To", "Auto-Submitted", "List-Unsubscribe",
  "List-Unsubscribe-Post", "List-Id", "Authentication-Results"]
  .map((name) => "metadataHeaders=" + name).join("&");

/** Outlook marks these only in the subject; Gmail and others also say so in Auto-Submitted. */
const AUTO_REPLY_SUBJECT = /^\s*(automatic reply|auto-?reply|out of office|自动(回复|答复))\s*[:：]/i;

/** An out-of-office note or another automatic answer. Notifications say "auto-generated" instead, which means nothing here. */
export const isAutoReply = (autoSubmitted = "", subject = ""): boolean =>
  /^\s*auto-replied\b/i.test(autoSubmitted) || AUTO_REPLY_SUBJECT.test(subject);

/** Gmail's tabs other than Primary. */
const FILED_CATEGORIES = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_UPDATES", "CATEGORY_FORUMS"];

/** "Dana <dana@x.com>, b@y.com" → ["dana@x.com", "b@y.com"], lowercased. */
export function parseAddresses(value = ""): string[] {
  return [...value.matchAll(/<([^<>\s]+@[^<>\s]+)>|([^\s,<>"]+@[^\s,<>"]+)/g)]
    .map((match) => (match[1] ?? match[2]).toLowerCase());
}

export async function loadMessage(id: string, account: string, signal?: AbortSignal): Promise<LoadedMessage> {
  const item = await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=metadata&${METADATA_HEADERS}`, { signal }, account);
  const header = (name: string) => item.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value;
  const labels = item.labelIds || [];
  const from = parseFrom(header("from"));
  const unsubscribe = parseUnsubscribe(header("list-unsubscribe"));
  // Gmail's own result is the topmost one, which is what header() finds.
  const isConfirmed = senderTrust([header("authentication-results") ?? ""], from.email) === "confirmed";
  return {
    id, threadId: item.threadId, accountId: account,
    subject: header("subject") || NO_SUBJECT,
    from,
    snippet: decodeEntities(item.snippet || ""),
    receivedAt: Number(item.internalDate),
    unread: labels.includes("UNREAD"),
    starred: labels.includes("STARRED"),
    automated: isAutomated(from.email),
    to: parseAddresses(header("to")),
    recipients: [...parseAddressList(header("to")), ...parseAddressList(header("cc"))],
    bulk: Boolean(unsubscribe || header("list-id")),
    filed: labels.some((l) => FILED_CATEGORIES.includes(l)),
    promotion: labels.includes("CATEGORY_PROMOTIONS"),
    important: labels.includes("IMPORTANT"),
    reply: Boolean(header("in-reply-to") || header("references")),
    autoReply: isAutoReply(header("auto-submitted"), header("subject")),
    unsubscribe,
    oneClick: isConfirmed ? oneClickFrom(header("list-unsubscribe"), header("list-unsubscribe-post")) : undefined,
    replyTo: header("reply-to"),
    rfcId: header("message-id"),
    references: header("references"),
  };
}

/** A list of mail, and the same list narrowed to unread and to starred: id-only calls that tell both without fetching details. */
export interface ListQuery {
  params: string;
  unreadParams: string;
  attachmentParams: string;
  /** Absent when everything listed is starred. */
  starredParams?: string;
}

const HAS_ATTACHMENT = "q=has:attachment";
export const STARRED_QUERY: ListQuery = {
  params: "labelIds=STARRED", unreadParams: "labelIds=STARRED&labelIds=UNREAD", attachmentParams: "labelIds=STARRED&" + HAS_ATTACHMENT,
};
export const searchQuery = (query: string): ListQuery => ({
  params: "q=" + encodeURIComponent(query),
  unreadParams: "q=" + encodeURIComponent(`(${query}) is:unread`),
  attachmentParams: "q=" + encodeURIComponent(`(${query}) has:attachment`),
  starredParams: "q=" + encodeURIComponent(`(${query}) is:starred`),
});
export { knownKey };

/**
 * Starred mail, or mail matching a Gmail search, read or not, newest first. Sender and subject never change, so
 * messages in `known` (keyed by knownKey) are not fetched again; whether they are read or starred comes from the lists.
 * `more` says that Gmail has older ones than these.
 */
export async function loadList(query: ListQuery, account: string, known: Map<string, Message> = new Map(),
  max = LIST_SIZE, signal?: AbortSignal): Promise<{ messages: LoadedMessage[]; more: boolean }> {
  const [found, unreadRefs, starredRefs] = await Promise.all([
    listIds(query.params, account, max + 1, signal), listIds(query.unreadParams, account, max, signal),
    query.starredParams ? listIds(query.starredParams, account, max, signal) : null,
  ]);
  const refs = found.slice(0, max);
  // Gmail lists newest first, so any unread message among the newest `max` is also among the newest `max` unread. The same goes for starred.
  const unread = new Set(unreadRefs.map((r) => r.id));
  const starred = starredRefs && new Set(starredRefs.map((r) => r.id));
  const missing = refs.map(({ id }) => id).filter((id) => !known.has(knownKey(account, id)));
  const loaded = new Map((await loadNew(missing, query.attachmentParams, account, max, signal)).map((m) => [m.id, m]));
  const messages = refs.flatMap(({ id }) => {
    const hit = known.get(knownKey(account, id));
    const message = hit ? { ...hit, accountId: account, unread: unread.has(id), starred: starred ? starred.has(id) : true } : loaded.get(id);
    return message ? [message] : [];
  });
  // Nothing readable at all is an outage, not an empty list.
  if (refs.length && !messages.length) throw new GmailError("errors.gmailFailed", SERVER_ERROR);
  return { messages, more: found.length > max };
}

/** One message Gmail can't serve right now, or that was just deleted, rather than trouble with the whole account. */
const isUnreadable = (error: unknown): boolean =>
  error instanceof GmailError && (error.status === NOT_FOUND || error.status >= SERVER_ERROR);

/** Loads these messages a few at a time. One that can't be read is left out, so the next load tries it again. */
async function loadDetails(ids: string[], account: string, signal?: AbortSignal): Promise<LoadedMessage[]> {
  const look = async (id: string): Promise<LoadedMessage[]> => {
    try {
      return [await loadMessage(id, account, signal)];
    } catch (error) {
      if (!isUnreadable(error)) throw error;
      console.warn("Letterglance could not read a message", error);
      return [];
    }
  };
  const loaded: LoadedMessage[] = [];
  for (let start = 0; start < ids.length; start += DETAIL_BATCH) {
    loaded.push(...(await Promise.all(ids.slice(start, start + DETAIL_BATCH).map(look))).flat());
  }
  return loaded;
}

/** Ids a list holds, or null when Gmail won't say: an old star or a missing paperclip is better than no mail. */
async function idsIfKnown(params: string, account: string, max: number, signal?: AbortSignal): Promise<Set<string> | null> {
  try {
    return new Set((await listIds(params, account, max, signal)).map((ref) => ref.id));
  } catch (error) {
    if (signal?.aborted) throw error;
    console.warn("Letterglance could not read stars or attachments", error);
    return null;
  }
}

/**
 * Loads messages seen for the first time. Their details don't say whether files are attached, so a list of the newest
 * mail that has some does. That never changes, so nothing is asked when there is nothing new.
 */
async function loadNew(ids: string[], attachmentParams: string, account: string, max: number, signal?: AbortSignal): Promise<LoadedMessage[]> {
  if (!ids.length) return [];
  const [loaded, attached] = await Promise.all([loadDetails(ids, account, signal), idsIfKnown(attachmentParams, account, max, signal)]);
  return loaded.map((m) => (attached?.has(m.id) ? { ...m, attachment: true } : m));
}

/**
 * A message's sender, subject and snippet never change, so only ids missing from `known` are fetched. Stars do change,
 * here and in Gmail, so a list of ids tells which of the known messages have one now.
 */
export async function loadInbox(account: string, known: { messages: Message[] } | null = null, max = INBOX_SCAN_SIZE): Promise<Inbox> {
  const [counts, refs, starred] = await Promise.all([loadCounts(account), listUnread(account, max), known?.messages.length ? idsIfKnown(UNREAD_PARAMS + "&labelIds=STARRED", account, max) : null]);
  const cached = new Map((known?.messages ?? []).map((m) => [m.id, m]));
  const missing = refs.map(({ id }) => id).filter((id) => !cached.has(id));
  const loaded = new Map((await loadNew(missing, UNREAD_PARAMS + "&" + HAS_ATTACHMENT, account, max)).map((m) => [m.id, m]));
  const messages = refs.flatMap(({ id }) => {
    const hit = cached.get(id);
    // Listed messages carry the UNREAD label, so a cached copy is unread too.
    const message = hit ? { ...hit, unread: true, starred: starred ? starred.has(id) : hit.starred } : loaded.get(id);
    return message ? [message] : [];
  });
  // Nothing readable at all is an outage, not an empty inbox.
  if (refs.length && !messages.length) throw new GmailError("errors.gmailFailed", SERVER_ERROR);
  return { email: account, total: counts.unread, messages };
}

function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(data.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

const decodeBase64Url = (data: string) => new TextDecoder().decode(bytesOf(data));

/** Text in UTF-8 or, where it isn't that, in the charset its part names. */
function decodeText(data: string, part: MessagePart): string {
  const bytes = bytesOf(data);
  const type = part.headers?.find((h) => h.name.toLowerCase() === "content-type")?.value;
  const charset = type?.match(/charset\s*=\s*"?([^\s";]+)/i)?.[1];
  for (const label of ["utf-8", charset]) {
    try { if (label) return new TextDecoder(label, { fatal: true }).decode(bytes); } catch { /* Another charset, or one the browser doesn't know. */ }
  }
  return new TextDecoder().decode(bytes);
}

/** Gmail sends the text of a large part separately, under an attachment id. */
const hasText = ({ body }: MessagePart) => Boolean(body?.data || body?.attachmentId);

function findPart(part: MessagePart | undefined, type: string): MessagePart | null {
  if (!part) return null;
  if (part.mimeType === type && (part.filename ? part.body?.data : hasText(part))) return part;
  for (const child of part.parts || []) {
    const found = findPart(child, type);
    if (found) return found;
  }
  return null;
}

/** Files with the message. Pictures its text places (by Content-ID, in `placed`) are part of the text instead. */
function findAttachments(part: MessagePart | undefined, placed: Set<string>): Attachment[] {
  if (!part) return [];
  const id = contentIdOf(part);
  const isPlaced = id !== undefined && PICTURE_TYPE.test(part.mimeType ?? "") && placed.has(id);
  const own = part.filename && !isPlaced ? [{ name: part.filename, size: part.body?.size }] : [];
  return [...own, ...(part.parts || []).flatMap((child) => findAttachments(child, placed))];
}

function contentIdOf(part: MessagePart): string | undefined {
  const value = part.headers?.find((h) => h.name.toLowerCase() === "content-id")?.value;
  return value && contentId(value);
}

/** The parts that make up the text, in order. Apple Mail puts text before and after an attachment in parts of their own. */
function textParts(part: MessagePart | undefined): MessagePart[] {
  if (!part || part.filename || part.mimeType === "message/rfc822") return [];
  if (/^text\/(html|plain)$/.test(part.mimeType ?? "")) return hasText(part) ? [part] : [];
  const children = (part.parts ?? []).map(textParts);
  if (part.mimeType !== "multipart/alternative") return children.flat();
  // HTML is preferred because it keeps link text ("Verify your email") and layout.
  return children.find((parts) => parts.some((child) => child.mimeType === "text/html")) ?? children.find((parts) => parts.length) ?? [];
}

/** Pictures that the HTML can place by Content-ID. */
function attachedPictures(part: MessagePart | undefined): [string, PictureAttachment][] {
  if (!part) return [];
  const id = contentIdOf(part);
  const { mimeType: type = "", body } = part;
  const own: [string, PictureAttachment][] = id && body?.attachmentId && PICTURE_TYPE.test(type) ? [[id, { id: body.attachmentId, type }]] : [];
  return [...own, ...(part.parts ?? []).flatMap(attachedPictures)];
}

function partBody(mimeType: string | undefined, text: string, attached: Map<string, PictureAttachment>): BodyText & Pick<MessageBody, "pictured"> {
  if (mimeType !== "text/html") return textToBody(text);
  const read = htmlToBody(text, BODY_LIMIT, { attached });
  return read.picturesLeftOut ? { ...read, pictured: htmlToBody(text, BODY_LIMIT, { attached, remote: true }).paragraphs } : read;
}

/** What an attachment id stands for, in base64url. */
async function loadAttachment(id: string, account: string, attachmentId: string): Promise<string> {
  const { data } = await gmail<{ data: string }>(`messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`, {}, account);
  return data;
}

/** The message as paragraphs and other blocks. */
export async function loadBody(id: string, account: string): Promise<MessageBody> {
  const item = await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=full`, {}, account);
  const plain = findPart(item.payload, "text/plain");
  const attached = new Map(attachedPictures(item.payload));
  const placed = new Set<string>();
  const read = async (part: MessagePart) => {
    const { data, attachmentId } = part.body ?? {};
    const text = data ? decodeBase64Url(data) : attachmentId ? decodeText(await loadAttachment(id, account, attachmentId), part) : "";
    const body = partBody(part.mimeType, text, attached);
    if (part.mimeType === "text/html" && body.paragraphs.length) for (const [, id] of text.matchAll(/\bcid:([^"'\s>)]+)/gi)) placed.add(contentId(id));
    return body;
  };
  const bodies = await Promise.all(textParts(item.payload).map(read));
  const shown = bodies.some((body) => body.paragraphs.length) ? bodies
    : [plain ? await read(plain) : textToBody(decodeEntities(item.snippet || ""))];
  return {
    paragraphs: shown.flatMap((body) => body.paragraphs), truncated: shown.some((body) => body.truncated), attachments: findAttachments(item.payload, placed),
    ...(bodies.some((body) => body.pictured) && { pictured: bodies.flatMap((body) => body.pictured ?? body.paragraphs) }),
  };
}

/** A picture attached to the message, as a data URL. */
export async function loadPicture(id: string, account: string, picture: PictureAttachment): Promise<string> {
  const data = await loadAttachment(id, account, picture.id);
  return `data:${picture.type};base64,${data.replace(/-/g, "+").replace(/_/g, "/")}`;
}

export function modify(id: string, body: { addLabelIds?: string[]; removeLabelIds?: string[] }, account: string): Promise<unknown> {
  return gmail(`messages/${encodeURIComponent(id)}/modify`, { method: "POST", body: JSON.stringify(body) }, account);
}

export function changeRead(id: string, read: boolean, account: string): Promise<unknown> {
  return modify(id, read ? { removeLabelIds: ["UNREAD"] } : { addLabelIds: ["UNREAD"] }, account);
}

export function changeArchived(id: string, archived: boolean, account: string): Promise<unknown> {
  return modify(id, archived ? { removeLabelIds: ["INBOX"] } : { addLabelIds: ["INBOX"] }, account);
}

/**
 * Moves a message to Gmail's Trash; it is never deleted for good here. Resolves to whether it was in the inbox, which
 * Undo needs: taking a message out of Trash doesn't put it back there. Gmail is asked when `inInbox` isn't known.
 */
export async function moveToTrash(id: string, account: string, inInbox?: boolean): Promise<boolean> {
  const wasInInbox = inInbox
    ?? Boolean((await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=minimal`, {}, account)).labelIds?.includes("INBOX"));
  await modify(id, { addLabelIds: ["TRASH"], removeLabelIds: wasInInbox ? ["INBOX"] : [] }, account);
  return wasInInbox;
}

export function restoreFromTrash(id: string, toInbox: boolean, account: string): Promise<unknown> {
  return modify(id, { addLabelIds: toInbox ? ["INBOX"] : [], removeLabelIds: ["TRASH"] }, account);
}

export function changeStarred(id: string, starred: boolean, account: string): Promise<unknown> {
  return modify(id, starred ? { addLabelIds: ["STARRED"] } : { removeLabelIds: ["STARRED"] }, account);
}

const base64 = (text: string): string => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(""));
const encodeBase64Url = (text: string): string => base64(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const isAscii = (value: string): boolean => /^[\x20-\x7e]*$/.test(value);
const oneLine = (value: string): string => value.replace(/[\r\n]+/g, " ").trim();
const encodeWord = (value: string): string => (isAscii(value) ? value : `=?UTF-8?B?${base64(value)}?=`);

function formatAddress({ name, email }: Sender): string {
  if (!name || name === email) return oneLine(email);
  const display = isAscii(name) ? `"${name.replace(/["\\]/g, "")}"` : encodeWord(name);
  return `${oneLine(display)} <${oneLine(email)}>`;
}

/** One address per line, since a header line may not pass 998 characters. */
const formatAddresses = (people: Sender[]): string => people.map(formatAddress).join(",\r\n ");

/** The RFC 2822 reply, threaded under the original through In-Reply-To and References, ending with the signature. */
export function replyMime(message: Message, text: string, from: string, signature = "", target = replyTarget(message, [], false)): string {
  const subject = message.subject === NO_SUBJECT ? "Re:" : /^re:/i.test(message.subject) ? message.subject : "Re: " + message.subject;
  const references = [message.references, message.rfcId].filter(Boolean).join(" ");
  const headers = [
    from && `From: ${oneLine(from)}`,
    `To: ${formatAddresses(target.to)}`,
    target.cc.length > 0 && `Cc: ${formatAddresses(target.cc)}`,
    `Subject: ${encodeWord(oneLine(subject))}`,
    message.rfcId && `In-Reply-To: ${oneLine(message.rfcId)}`,
    references && `References: ${oneLine(references)}`,
  ];
  return plainMime(headers, withSignature(text, signature));
}

/** An RFC 2822 message with a single base64 text/plain body. Empty headers are left out. */
function plainMime(headers: (string | false | undefined)[], text: string): string {
  const all = [...headers, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64"].filter(Boolean);
  const body = base64(text.replace(/\r?\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n");
  return all.join("\r\n") + "\r\n\r\n" + body;
}

/**
 * Asks a sender to stop. The request to its site is the fixed one RFC 8058 defines, without cookies or a referrer.
 * Without access to that site the browser hides the answer, so this resolves once the request got there; it can't
 * tell whether the sender accepted it.
 */
export async function sendUnsubscribe(way: OneClick, from: string, account: string): Promise<void> {
  if (way.kind === "mail") {
    const raw = encodeBase64Url(plainMime([from && `From: ${oneLine(from)}`, `To: ${oneLine(way.to)}`, `Subject: ${encodeWord(oneLine(way.subject))}`], way.body));
    await gmail("messages/send", { method: "POST", body: JSON.stringify({ raw }) }, account);
    return;
  }
  try {
    await fetch(way.url, {
      method: "POST", mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      // It still goes out if the popup closes meanwhile.
      keepalive: true,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
    });
  } catch {
    throw new LocalizedError("errors.unsubscribeNotSent");
  }
}

/** Saves the reply as a draft in its thread, so it waits in Gmail rather than in the popup. Resolves to the draft id. */
export async function createReplyDraft(message: Message, text: string, from: string, signature: string, target: ReplyTarget): Promise<string> {
  const raw = encodeBase64Url(replyMime(message, text, from, signature, target));
  const draft = await gmail<{ id?: string }>("drafts", { method: "POST", body: JSON.stringify({ message: { raw, threadId: message.threadId } }) },
    message.accountId);
  if (!draft?.id) throw new LocalizedError("errors.draftNotSaved");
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
  if (split < 0) throw new LocalizedError("errors.draftUnreadable");
  const text = decodeBase64(mime.slice(split + 4)).replace(/\r\n/g, "\n");
  return signatureChars > 0 ? text.slice(0, Math.max(0, text.length - signatureChars)) : text;
}

/** The typed text of a waiting reply's draft, read back from Gmail. */
export async function readDraftText(draftId: string, account: string, signatureChars = 0): Promise<string> {
  const draft = await gmail<{ message?: { raw?: string } }>("drafts/" + encodeURIComponent(draftId) + "?format=raw", {}, account);
  const raw = draft?.message?.raw;
  if (!raw) throw new LocalizedError("errors.draftUnreadable");
  return replyTextFromMime(decodeBase64Url(raw), signatureChars);
}

/** `gone`: there was no draft to send. `unsure`: Gmail didn't say whether it went, and couldn't be asked. */
export type SendOutcome = "sent" | "unsent" | "unsure" | "gone";

/**
 * Sends a draft. Without a clear answer (too slow, a lost connection, a server error) the mail may still have gone out,
 * so this looks for the draft: Gmail deletes it on sending. One that is still there may be on its way, so it looks again.
 */
export async function sendDraft(draftId: string, account: string): Promise<SendOutcome> {
  try {
    await gmail("drafts/send", { method: "POST", body: JSON.stringify({ id: draftId }) }, account);
    return "sent";
  } catch (error) {
    console.warn("Letterglance got no confirmation that a reply was sent", error);
    if (error instanceof GmailError && error.status === NOT_FOUND) return "gone";
    if (error instanceof ReconnectError || (error instanceof GmailError && error.status < SERVER_ERROR)) return "unsent";
  }
  let outcome: SendOutcome = "unsure";
  for (const delay of SENT_CHECK_DELAYS_MS) {
    await wait(delay);
    try {
      await gmail("drafts/" + encodeURIComponent(draftId) + "?format=minimal", {}, account);
      outcome = "unsent";
    } catch (error) {
      if (error instanceof GmailError && error.status === NOT_FOUND) return "sent";
      outcome = "unsure";
    }
  }
  return outcome;
}

export function deleteDraft(draftId: string, account: string): Promise<unknown> {
  return gmail("drafts/" + encodeURIComponent(draftId), { method: "DELETE" }, account);
}

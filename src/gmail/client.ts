/** Gmail REST calls shared by the popup and the background worker (so nothing here may need the DOM at load). */
import { htmlToParagraphs, textToParagraphs } from "./body.ts";
import { RECONNECT_MESSAGE, accountToken, forgetAccountToken } from "./auth.ts";
import type { Message, Paragraph } from "../shared/types.ts";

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
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(BASE + path, {
        ...options, signal, cache: "no-store",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      });
    } catch (error) {
      if (signal.aborted) throw new Error("Gmail took too long to respond. Retry the inbox.");
      throw error;
    }
    if (response.ok) return (await response.json()) as T;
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
interface MessagePart { mimeType?: string; body?: { data?: string }; parts?: MessagePart[]; headers?: Header[] }
interface RawMessage { threadId: string; internalDate: string; snippet?: string; labelIds?: string[]; payload?: MessagePart }

export interface Counts { unread: number; total: number }
export interface LoadedMessage extends Message { unread: boolean }
export interface Inbox { email: string; total: number; messages: LoadedMessage[] }

/** Unread and total counts for the inbox. Works with the gmail.labels scope alone. */
export async function loadCounts(account = PRIMARY): Promise<Counts> {
  const inbox = await gmail<Label>("labels/INBOX", {}, account);
  return { unread: inbox.messagesUnread || 0, total: inbox.messagesTotal || 0 };
}

export async function listUnread(account = PRIMARY, max = INBOX_PAGE_SIZE): Promise<MessageRef[]> {
  const page = await gmail<{ messages?: MessageRef[] }>(`messages?labelIds=INBOX&labelIds=UNREAD&maxResults=${max}`, {}, account);
  return page.messages || [];
}

export async function loadMessage(id: string, account = PRIMARY): Promise<LoadedMessage> {
  const item = await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`, {}, account);
  const header = (name: string) => item.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value;
  return {
    id, threadId: item.threadId, accountId: account,
    subject: header("subject") || "(No subject)",
    from: parseFrom(header("from")),
    snippet: decodeEntities(item.snippet || ""),
    receivedAt: Number(item.internalDate),
    unread: (item.labelIds || []).includes("UNREAD"),
  };
}

/** An added account's id is its address; the Chrome account's address can change with the browser sign-in. */
async function profileAddress(account: string): Promise<string> {
  if (account !== PRIMARY) return account;
  return (await gmail<{ emailAddress: string }>("profile", {}, account)).emailAddress;
}

/** A message's sender, subject and snippet never change, so only ids missing from `known` are fetched. */
export async function loadInbox(account = PRIMARY, known: { messages: Message[] } | null = null): Promise<Inbox> {
  const [email, counts, refs] = await Promise.all([profileAddress(account), loadCounts(account), listUnread(account)]);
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

/** The message as paragraphs; HTML is preferred because it keeps link text ("Verify your email") and layout. */
export async function loadBody(id: string, account = PRIMARY): Promise<Paragraph[]> {
  const item = await gmail<RawMessage>(`messages/${encodeURIComponent(id)}?format=full`, {}, account);
  const html = findPart(item.payload, "text/html");
  if (html?.body?.data) {
    const paragraphs = htmlToParagraphs(decodeBase64Url(html.body.data));
    if (paragraphs.length) return paragraphs;
  }
  const plain = findPart(item.payload, "text/plain");
  return textToParagraphs(plain?.body?.data ? decodeBase64Url(plain.body.data) : decodeEntities(item.snippet || ""));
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

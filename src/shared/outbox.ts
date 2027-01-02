/**
 * Replies waiting out their Undo window. Each is a Gmail draft; only its ids and due time are kept, in
 * chrome.storage.session (memory), one key per reply so the popup and the worker never overwrite each other.
 */
import { sessionKeys } from "./store.ts";

export interface PendingSend {
  draftId: string;
  accountId: string;
  threadId?: string;
  /** The recipient's name, for the notification if sending fails. */
  to: string;
  /** The message replied to, so an Undo after the popup reopened can put the text back in its reply box. */
  messageId?: string;
  /** How many characters at the end of the draft's text are the signature, so Undo can give back only what was typed. */
  signatureChars?: number;
  /** It goes to everyone, not only the sender, so Undo can put that choice back too. */
  all?: boolean;
  dueAt: number;
}

const PREFIX = "lg:outbox:";
const keyFor = (draftId: string): string => PREFIX + draftId;

/** Message types between the popup and the worker. */
export const OUTBOX_WAKE = "outbox-wake";
export const REPLY_SENT = "reply-sent";
export const REPLY_FAILED = "reply-failed";
/** The message a sent reply answers is now marked as read. */
export const REPLY_READ = "reply-read";

export function parsePending(value: unknown): PendingSend | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.draftId !== "string" || typeof v.accountId !== "string" || typeof v.dueAt !== "number") return null;
  return {
    draftId: v.draftId,
    accountId: v.accountId,
    threadId: typeof v.threadId === "string" ? v.threadId : undefined,
    to: typeof v.to === "string" ? v.to : "",
    messageId: typeof v.messageId === "string" ? v.messageId : undefined,
    signatureChars: typeof v.signatureChars === "number" && v.signatureChars >= 0 ? v.signatureChars : 0,
    all: v.all === true,
    dueAt: v.dueAt,
  };
}

export function addPending(entry: PendingSend): Promise<void> {
  return chrome.storage.session.set({ [keyFor(entry.draftId)]: entry });
}

/** Every waiting reply, soonest first. */
export async function listPending(): Promise<PendingSend[]> {
  const keys = (await sessionKeys()).filter((key) => key.startsWith(PREFIX));
  if (!keys.length) return [];
  const data = await chrome.storage.session.get(keys);
  return Object.values(data)
    .map(parsePending)
    .filter((entry): entry is PendingSend => entry !== null)
    .sort((a, b) => a.dueAt - b.dueAt);
}

/** Removes a waiting reply and returns it; null when it was already sent or cancelled. */
export async function takePending(draftId: string): Promise<PendingSend | null> {
  const key = keyFor(draftId);
  const entry = parsePending((await chrome.storage.session.get(key))[key]);
  if (entry) await chrome.storage.session.remove(key);
  return entry;
}

/**
 * Replies waiting out their Undo window. Each is a Gmail draft; only its ids and due time are kept, in
 * chrome.storage.session (memory), one key per reply so the popup and the worker never overwrite each other.
 *
 * Closing Chrome clears that memory, so the reply would stay in Drafts without a word. Each waiting reply therefore also
 * leaves a mark on disk, which names its account and nothing else, and a twin of the mark in session memory. A mark
 * without its twin is a reply Chrome closed on.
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
  /** Its mark on disk. */
  mark?: string;
}

const PREFIX = "lg:outbox:";
const MARK_PREFIX = "lg:unsent:";
const TWIN_PREFIX = "lg:sending:";
const TOLD_PREFIX = "lg:unsentTold:";
const keyFor = (draftId: string): string => PREFIX + draftId;

/** Message types between the popup and the worker. */
export const OUTBOX_WAKE = "outbox-wake";
export const REPLY_SENT = "reply-sent";
/** With `unsure`, it may have been sent all the same. */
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
    mark: typeof v.mark === "string" ? v.mark : undefined,
  };
}

export async function addPending(entry: PendingSend): Promise<void> {
  const mark = crypto.randomUUID();
  // The twin comes first, so the mark never looks left behind.
  await chrome.storage.session.set({ [keyFor(entry.draftId)]: { ...entry, mark }, [TWIN_PREFIX + mark]: true });
  // Without the mark the reply still goes out; only the note after a restart is lost.
  await chrome.storage.local.set({ [MARK_PREFIX + mark]: { accountId: entry.accountId } })
    .catch((error: unknown) => console.warn("Letterglance could not mark a waiting reply", error));
}

/** The reply was sent, undone or reported as failed, so there is nothing to tell about it after a restart. */
export async function forgetPending({ mark }: Pick<PendingSend, "mark">): Promise<void> {
  if (!mark) return;
  await chrome.storage.local.remove(MARK_PREFIX + mark);
  await chrome.storage.session.remove(TWIN_PREFIX + mark);
}

export interface UnsentReply {
  mark: string;
  accountId: string;
}

/** Replies Chrome closed on before they were known to be sent. Their drafts are in Gmail. */
export async function listUnsent(): Promise<UnsentReply[]> {
  const marks = Object.keys(await chrome.storage.local.get(null)).filter((key) => key.startsWith(MARK_PREFIX)).map((key) => key.slice(MARK_PREFIX.length));
  if (!marks.length) return [];
  const twins = await chrome.storage.session.get(marks.map((mark) => TWIN_PREFIX + mark));
  const alone = marks.filter((mark) => !(TWIN_PREFIX + mark in twins));
  if (!alone.length) return [];
  // Read again: a reply that was sent between the two reads has lost both.
  const left = await chrome.storage.local.get(alone.map((mark) => MARK_PREFIX + mark));
  return Object.entries(left).map(([key, value]) => ({
    mark: key.slice(MARK_PREFIX.length), accountId: String((value as Partial<UnsentReply> | null)?.accountId ?? ""),
  }));
}

/** The user has been told and has seen it. */
export async function forgetUnsent(accountId: string): Promise<void> {
  const keys = (await listUnsent()).filter((reply) => reply.accountId === accountId).map((reply) => MARK_PREFIX + reply.mark);
  if (keys.length) await chrome.storage.local.remove(keys);
}

/** Unsent replies no notification has told about since Chrome started. They count as told from now on. */
export async function takeUntold(): Promise<UnsentReply[]> {
  const unsent = await listUnsent();
  if (!unsent.length) return [];
  const told = await chrome.storage.session.get(unsent.map((reply) => TOLD_PREFIX + reply.mark));
  const untold = unsent.filter((reply) => !(TOLD_PREFIX + reply.mark in told));
  if (untold.length) await chrome.storage.session.set(Object.fromEntries(untold.map((reply) => [TOLD_PREFIX + reply.mark, true])));
  return untold;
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

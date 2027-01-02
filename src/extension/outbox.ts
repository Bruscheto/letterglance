/** Sends replies when their Undo window ends, whether or not the popup is still open. */
import { GmailError, changeRead, sendDraft } from "../gmail/client.ts";
import { REPLY_FAILED, REPLY_READ, REPLY_SENT, forgetPending, listPending, takePending, takeUntold } from "../shared/outbox.ts";
import type { PendingSend } from "../shared/outbox.ts";
import { checkMail, notifyLeftBehind, notifyUnsent } from "./checker.ts";

export const OUTBOX_ALARM = "outbox";
const NOT_FOUND = 404;

const timers = new Map<string, ReturnType<typeof setTimeout>>();

const tell = (type: string, draftId: string, details = {}): void => {
  chrome.runtime.sendMessage({ type, draftId, ...details }).catch(() => {});
};

/**
 * Chrome can stop the worker inside a window, taking its timers with it; the alarm wakes it to send what is due.
 * Alarms fire no sooner than 30 seconds out, so the timer is the usual path and the alarm only a fallback.
 */
async function armAlarm(): Promise<void> {
  const [next] = await listPending();
  if (next) await chrome.alarms.create(OUTBOX_ALARM, { when: next.dueAt });
  else await chrome.alarms.clear(OUTBOX_ALARM);
}

/** A message the user has answered no longer waits for them. If Gmail refuses, it only stays unread. */
async function markAnswered({ accountId, messageId, draftId }: PendingSend): Promise<void> {
  if (!messageId) return;
  try {
    await changeRead(messageId, true, accountId);
    tell(REPLY_READ, draftId, { accountId, messageId });
    await checkMail();
  } catch (error) {
    console.warn("Letterglance could not mark an answered message as read", error);
  }
}

async function send(entry: PendingSend): Promise<void> {
  try {
    await sendDraft(entry.draftId, entry.accountId);
    tell(REPLY_SENT, entry.draftId);
  } catch (error) {
    // Undo deleted the draft in the moment the window ended: nothing was meant to be sent.
    if (error instanceof GmailError && error.status === NOT_FOUND) return;
    console.warn("Letterglance could not send a reply", error);
    tell(REPLY_FAILED, entry.draftId);
    await notifyUnsent(entry.accountId, entry.threadId, entry.to);
    return;
  }
  await markAnswered(entry);
}

async function sendWhenDue(draftId: string): Promise<void> {
  timers.delete(draftId);
  const entry = await takePending(draftId);
  if (entry) {
    await send(entry);
    await forgetPending(entry);
  }
  await armAlarm();
}

/** Says which accounts have a reply Chrome closed on. It isn't sent now: the user may have changed their mind, or sent it from Gmail. */
export async function tellUnsent(): Promise<void> {
  const counts = new Map<string, number>();
  for (const { accountId } of await takeUntold()) counts.set(accountId, (counts.get(accountId) ?? 0) + 1);
  for (const [accountId, count] of counts) await notifyLeftBehind(accountId, count);
}

/** Times every waiting reply; anything already due goes now. Safe to call on every worker start, alarm and message. */
export async function runOutbox(): Promise<void> {
  const pending = await listPending();
  const now = Date.now();
  for (const entry of pending) {
    if (timers.has(entry.draftId)) continue;
    timers.set(entry.draftId, setTimeout(() => {
      sendWhenDue(entry.draftId).catch((error: unknown) => console.warn("Letterglance could not send a reply", error));
    }, Math.max(0, entry.dueAt - now)));
  }
  await armAlarm();
}

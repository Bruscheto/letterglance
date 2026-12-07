/** Background mail checks: badge, notifications and snooze wake-ups. Runs in the service worker (no DOM). */
import { GmailError, changeRead, isAutomated, listUnread, loadCounts, loadMessage } from "../gmail/client.ts";
import type { LoadedMessage } from "../gmail/client.ts";
import { BADGE_COLOR, badgeCount, badgeText } from "../shared/badge.ts";
import type { BadgeRow } from "../shared/badge.ts";
import { gmailUrl } from "../shared/model.ts";
import { readShared, removeSnooze, saveShared } from "../shared/store.ts";
import type { KnownByAccount, SnoozeEntry } from "../shared/store.ts";
import type { Account, Settings } from "../shared/types.ts";

const MAX_NOTIFICATIONS = 3;
const ICON = "icons/icon-128.png";
const FORBIDDEN = 403;

/** Notification ids carry what a click needs: kind|accountId|messageId|threadId. */
type NotificationKind = "msg" | "inbox";
const notificationId = (kind: NotificationKind, ...parts: (string | undefined)[]): string => [kind, ...parts].join("|");
function parseNotificationId(id: string) {
  const [kind, accountId, messageId, threadId] = id.split("|");
  return { kind: kind as NotificationKind, accountId, messageId, threadId };
}

interface AccountCheck extends BadgeRow {
  account: Account;
  known: KnownByAccount[string];
  arrived: LoadedMessage[];
}

async function checkAccount(account: Account, known: KnownByAccount[string] | undefined, snoozed: Record<string, SnoozeEntry>): Promise<AccountCheck> {
  const counts = await loadCounts(account.id);
  let ids: string[] = [];
  let details: LoadedMessage[] = [];
  try {
    ids = (await listUnread(account.id)).map((m) => m.id);
    const unknown = known ? ids.filter((id) => !known[id]) : ids;
    details = await Promise.all(unknown.map((id) => loadMessage(id, account.id)));
  } catch (error) {
    // With only the gmail.labels scope Gmail refuses message reads; the counts above still drive the badge.
    if (!(error instanceof GmailError && error.status === FORBIDDEN)) throw error;
  }
  const nextKnown = Object.fromEntries(ids.map((id) => [
    id,
    known?.[id] ?? { automated: isAutomated(details.find((d) => d.id === id)?.from.email) },
  ]));
  const isSnoozed = (id: string) => snoozed[id]?.accountId === account.id;
  return {
    account,
    unread: Math.max(0, counts.unread - ids.filter(isSnoozed).length),
    people: ids.filter((id) => !isSnoozed(id) && !nextKnown[id].automated).length,
    known: nextKnown,
    // Nothing counts as new on an account's first check, so installing never floods notifications.
    arrived: known ? details.filter((d) => !isSnoozed(d.id)) : [],
  };
}

async function notifyArrivals(result: AccountCheck, settings: Settings): Promise<void> {
  if (settings.notify === "off" || !result.account.notify) return;
  const list = result.arrived.filter((m) => settings.notify === "all" || !isAutomated(m.from.email));
  if (!list.length) return;
  if (list.length > MAX_NOTIFICATIONS) {
    await chrome.notifications.create(notificationId("inbox", result.account.id), {
      type: "basic", iconUrl: ICON, title: `${list.length} new messages`, message: `In ${result.account.label}`,
    });
    return;
  }
  for (const m of list) {
    await chrome.notifications.create(notificationId("msg", result.account.id, m.id, m.threadId), {
      type: "basic", iconUrl: ICON, title: m.from.name, message: m.subject, contextMessage: result.account.label,
      buttons: [{ title: "Mark as read" }],
    });
  }
}

async function runCheck(): Promise<AccountCheck[]> {
  const { accounts, settings, snoozed, known } = await readShared();
  const results = await Promise.allSettled(accounts.map((a) => checkAccount(a, known[a.id], snoozed)));
  const checked = results.flatMap((r, i) => {
    if (r.status === "fulfilled") return [r.value];
    console.warn(`Letterglance could not check ${accounts[i].id}: ${(r.reason as Error)?.message}`);
    return [];
  });
  if (!checked.length) return checked;
  const nextKnown = Object.fromEntries(accounts.map((a) => [a.id, checked.find((r) => r.account.id === a.id)?.known ?? known[a.id] ?? {}]));
  await saveShared({ known: nextKnown });
  await chrome.action.setBadgeText({ text: badgeText(badgeCount(settings, checked)) });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  for (const result of checked) await notifyArrivals(result, settings);
  return checked;
}

let running: Promise<AccountCheck[]> | null = null;

/** Checks every account once. Overlapping calls share the check already in flight. */
export function checkMail(): Promise<AccountCheck[]> {
  running ??= runCheck().finally(() => {
    running = null;
  });
  return running;
}

/** Brings a snoozed message back and reminds the user, unless it was read elsewhere meanwhile. */
export async function wakeSnoozed(messageId: string): Promise<void> {
  const entry = await removeSnooze(messageId);
  if (!entry) return;
  const { accounts } = await readShared();
  const account = accounts.find((a) => a.id === entry.accountId);
  const message = account ? await loadMessage(messageId, account.id).catch(() => null) : null;
  if (account && message?.unread) {
    await chrome.notifications.create(notificationId("msg", account.id, messageId, entry.threadId), {
      type: "basic", iconUrl: ICON, title: message.from.name, message: message.subject, contextMessage: `Snoozed message in ${account.label}`,
      buttons: [{ title: "Mark as read" }],
    });
  }
  await checkMail();
}

export async function openFromNotification(id: string): Promise<void> {
  const { kind, accountId, threadId } = parseNotificationId(id);
  const { accounts } = await readShared();
  const account = accounts.find((a) => a.id === accountId);
  await chrome.tabs.create({ url: gmailUrl(account, kind === "msg" ? { threadId } : null) });
  await chrome.notifications.clear(id);
}

export async function markReadFromNotification(id: string): Promise<void> {
  const { accountId, messageId } = parseNotificationId(id);
  await chrome.notifications.clear(id);
  if (!messageId) return;
  await changeRead(messageId, true, accountId);
  await checkMail();
}

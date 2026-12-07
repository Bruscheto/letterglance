import { changeRead, isAutomated, listUnread, loadCounts, loadMessage } from "../gmail.js";
import { gmailUrl } from "../popup/model.js";
import { BADGE_COLOR, badgeCount, badgeText } from "./badge.js";
import { KEYS, readShared, removeSnooze, writeShared } from "./storage.js";

const MAX_NOTIFICATIONS = 3;
const ICON = "icons/icon-128.png";
const FORBIDDEN = 403;

/** Notification ids carry what a click needs: kind|accountId|messageId|threadId. */
const notificationId = (...parts) => parts.join("|");
const parseNotificationId = (id) => {
  const [kind, accountId, messageId, threadId] = id.split("|");
  return { kind, accountId, messageId, threadId };
};

async function checkAccount(account, known, snoozed) {
  const counts = await loadCounts(account.id);
  let ids = [];
  let details = [];
  try {
    ids = (await listUnread(account.id)).map((m) => m.id);
    const unknown = known ? ids.filter((id) => !known[id]) : ids;
    details = await Promise.all(unknown.map((id) => loadMessage(id, account.id)));
  } catch (error) {
    // With only the gmail.labels scope Gmail refuses message reads; the counts above still drive the badge.
    if (error.status !== FORBIDDEN) throw error;
  }
  const nextKnown = Object.fromEntries(ids.map((id) => [
    id,
    known?.[id] ?? { automated: isAutomated(details.find((d) => d.id === id)?.from.email) },
  ]));
  const isSnoozed = (id) => snoozed[id]?.accountId === account.id;
  return {
    account,
    unread: Math.max(0, counts.unread - ids.filter(isSnoozed).length),
    people: ids.filter((id) => !isSnoozed(id) && !nextKnown[id].automated).length,
    known: nextKnown,
    // Nothing counts as new on an account's first check, so installing never floods notifications.
    arrived: known ? details.filter((d) => !isSnoozed(d.id)) : [],
  };
}

async function notifyArrivals(result, settings) {
  if (settings.notify === "off" || result.account.notify === false) return;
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

async function runCheck() {
  const { accounts, settings, snoozed, known } = await readShared();
  const results = await Promise.allSettled(accounts.map((a) => checkAccount(a, known[a.id], snoozed)));
  const checked = results.flatMap((r, i) => {
    if (r.status === "fulfilled") return [r.value];
    console.warn(`Letterglance could not check ${accounts[i].id}: ${r.reason?.message}`);
    return [];
  });
  if (!checked.length) return checked;
  const nextKnown = Object.fromEntries(accounts.map((a) => [a.id, checked.find((r) => r.account.id === a.id)?.known ?? known[a.id]]));
  await writeShared({ [KEYS.known]: nextKnown });
  await chrome.action.setBadgeText({ text: badgeText(badgeCount(settings, checked)) });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  for (const result of checked) await notifyArrivals(result, settings);
  return checked;
}

let running = null;

/** Checks every account once. Overlapping calls share the check already in flight. */
export function checkMail() {
  running ??= runCheck().finally(() => {
    running = null;
  });
  return running;
}

/** Brings a snoozed message back and reminds the user, unless it was read elsewhere meanwhile. */
export async function wakeSnoozed(messageId) {
  const entry = await removeSnooze(messageId);
  if (!entry) return;
  const { accounts } = await readShared();
  const account = accounts.find((a) => a.id === entry.accountId);
  const message = account ? await loadMessage(messageId, account.id).catch(() => null) : null;
  if (message?.unread) {
    await chrome.notifications.create(notificationId("msg", account.id, messageId, entry.threadId), {
      type: "basic", iconUrl: ICON, title: entry.from, message: entry.subject, contextMessage: `Snoozed message in ${account.label}`,
      buttons: [{ title: "Mark as read" }],
    });
  }
  await checkMail();
}

export async function openFromNotification(id) {
  const { kind, accountId, threadId } = parseNotificationId(id);
  const { accounts } = await readShared();
  const account = accounts.find((a) => a.id === accountId);
  await chrome.tabs.create({ url: gmailUrl(account, kind === "msg" ? { threadId } : null) });
  await chrome.notifications.clear(id);
}

export async function markReadFromNotification(id) {
  const { accountId, messageId } = parseNotificationId(id);
  await chrome.notifications.clear(id);
  if (!messageId) return;
  await changeRead(messageId, true, accountId);
  await checkMail();
}

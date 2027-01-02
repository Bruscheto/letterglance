/** Background mail checks: badge, notifications and snooze wake-ups. Runs in the service worker (no DOM). */
import { gmailId, knownKey, messageKey } from "../shared/messageKey.ts";
import { GmailError, changeRead, isAutomated, loadCounts, loadInbox, loadMessage } from "../gmail/client.ts";
import type { Inbox, LoadedMessage } from "../gmail/client.ts";
import { contextFrom, readGlanceCache, readGlanced, refreshGlance, writeGlanced } from "../gmail/glance.ts";
import { shouldNotify, unseenNeeds } from "../shared/glance.ts";
import { BADGE_COLOR, badgeCount, badgeText } from "../shared/badge.ts";
import type { BadgeRow } from "../shared/badge.ts";
import { displayLabel, gmailUrl, inQuietHours } from "../shared/model.ts";
import {
  connectedAccounts, isDue, isSnoozed, readCheckedAt, readInbox, readKnown, readShared, readSnooze, removeSnooze, saveShared, snoozeOf, withKnown,
  writeCheckedAt, writeInbox, writeKnown,
} from "../shared/store.ts";
import type { KnownByAccount, NewestByAccount, SnoozeEntry } from "../shared/store.ts";
import type { Account, GlanceContext, Settings } from "../shared/types.ts";
import { mailSoundPath } from "../shared/mailSound.ts";
import { ReconnectError } from "../shared/errors.ts";
import { forgetUnsent } from "../shared/outbox.ts";
import { createI18n } from "../i18n/index.ts";
import { restingAccounts, trackSignin } from "./health.ts";

const MAX_NOTIFICATIONS = 3;
export const ICON = "icons/icon-128.png";
const NOT_FOUND = 404;
/** Gmail can list a message a while after the arrival time it gives it, so mail this much older than the newest still counts as new. */
const LATE_ARRIVAL_MS = 60 * 60_000;
/** Ids already chimed for, so the popup and the worker noticing the same mail chime once. */
const CHIMED_LIMIT = 200;
/** Arrivals noticed within this long of a chime (several accounts in one check) share it. */
const CHIME_GAP_MS = 2000;
/** A notification never waits longer than this for its sound: audio can stall while an output device wakes up. */
const CHIME_TIMEOUT_MS = 1500;

/** Notification ids carry what a click needs: kind|accountId|messageId|threadId. */
type NotificationKind = "msg" | "inbox" | "spam" | "signin" | "test" | "drafts";
export const notificationId = (kind: NotificationKind, ...parts: (string | undefined)[]): string => [kind, ...parts].join("|");
function parseNotificationId(id: string) {
  const [kind, accountId, messageId, threadId] = id.split("|");
  return { kind: kind as NotificationKind, accountId, messageId, threadId };
}

interface AccountCheck extends BadgeRow {
  account: Account;
  /** The unread mail listed, or null when Gmail only gave the counts. */
  listed: LoadedMessage[] | null;
  newest: number | undefined;
  arrived: LoadedMessage[];
  context: GlanceContext;
}

/** Loads the inbox and keeps it as the popup's snapshot, so the popup opens with mail no older than one check. */
async function loadAndCache(accountId: string): Promise<Inbox & { countsOnly?: boolean }> {
  try {
    const inbox = await loadInbox(accountId, await readInbox(accountId));
    if (!(await connectedAccounts()).some((a) => a.id === accountId)) throw new Error("Account removed during check");
    await writeInbox(accountId, { ...inbox, updated: Date.now() });
    return inbox;
  } catch (error) {
    // With only the gmail.labels scope Gmail refuses message reads; the counts still drive the badge.
    if (!(error instanceof GmailError && error.denied)) throw error;
    return { email: "", total: (await loadCounts(accountId)).unread, messages: [], countsOnly: true };
  }
}

/** The glance for this inbox; a failed lookup falls back to what was known, so the badge still counts. */
async function glanceFor(account: Account, inbox: Inbox) {
  try {
    return contextFrom(await refreshGlance(account.id, inbox.email || account.email, inbox.messages));
  } catch (error) {
    console.warn(`Letterglance could not check what needs you in ${account.id}`, error);
    return contextFrom(await readGlanceCache(account.id));
  }
}

async function checkAccount(account: Account, known: KnownByAccount[string] | undefined, newest: number | undefined,
  snoozed: Record<string, SnoozeEntry>, glanced: string[]): Promise<AccountCheck> {
  const inbox = await loadAndCache(account.id);
  const context = await glanceFor(account, inbox);
  const asleep = (id: string) => isSnoozed(snoozed, account.id, id);
  const seen = glanced.filter((key) => !key.includes(":") || key.startsWith(knownKey(account.id, ""))).map(gmailId);
  const awake = inbox.messages.filter((m) => !asleep(m.id));
  // Nothing counts as new on an account's first check, so installing never floods notifications. Seen ids are
  // gone after a browser restart, but the newest arrival time is kept, so mail that came meanwhile still notifies.
  const isFirst = !known && newest === undefined;
  // Only the newest unread are listed, so reading them brings older unread into the list: those are not new.
  const after = (newest ?? 0) - (known ? LATE_ARRIVAL_MS : 0);
  // A snoozed message comes back with its own reminder.
  const isNew = (m: LoadedMessage) => !known?.[m.id] && !snoozeOf(snoozed, account.id, m.id) && m.receivedAt > after;
  return {
    account,
    unread: Math.max(0, inbox.total - (inbox.messages.length - awake.length)),
    people: awake.filter((m) => !isAutomated(m.from.email)).length,
    needs: unseenNeeds(awake, context, seen).length,
    listed: inbox.countsOnly ? null : inbox.messages,
    // An empty inbox is recorded too: whatever is unread after a restart came later.
    newest: inbox.countsOnly ? newest : Math.max(newest ?? 0, ...inbox.messages.map((m) => m.receivedAt)),
    arrived: isFirst ? [] : inbox.messages.filter(isNew),
    context,
  };
}

async function playMailSound(sound: Settings["mailSound"]): Promise<boolean> {
  try {
    if (!chrome.offscreen) return false;
    if (!(await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] })).length) {
      await chrome.offscreen.createDocument({
        url: "mail-audio.html", reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
        justification: "Play a short sound when new mail arrives.",
      });
    }
    return await chrome.runtime.sendMessage({ type: "play-mail-sound", path: mailSoundPath(sound) }) === true;
  } catch {
    return false;
  }
}

let chimedIds: string[] = [];
let lastChime: { at: number; played: Promise<boolean> } | undefined;

/** One chime per new message, however many contexts notice it. Resolves true when a chime covers these ids. */
export function chimeFor(ids: string[], sound: Settings["mailSound"]): Promise<boolean> {
  const fresh = ids.filter((id) => !chimedIds.includes(id));
  chimedIds = [...chimedIds, ...fresh].slice(-CHIMED_LIMIT);
  if (!fresh.length) return lastChime?.played ?? Promise.resolve(true);
  if (lastChime && Date.now() - lastChime.at < CHIME_GAP_MS) return lastChime.played;
  const played = Promise.race([playMailSound(sound), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), CHIME_TIMEOUT_MS))]);
  lastChime = { at: Date.now(), played };
  return played;
}

/** Shows a notification; false when Chrome refused, so one failure never costs the others theirs. */
async function show(id: string, options: chrome.notifications.NotificationCreateOptions): Promise<boolean> {
  try {
    await chrome.notifications.create(id, options);
    return true;
  } catch (error) {
    console.warn("Letterglance could not show a notification", error);
    return false;
  }
}

/** Notifies about an account's new mail. Resolves with the messages whose notification failed. */
async function notifyArrivals(result: AccountCheck, settings: Settings): Promise<LoadedMessage[]> {
  if (settings.notify === "off" || !result.account.notify || inQuietHours(settings)) return [];
  const list = result.arrived.filter((m) => shouldNotify(m, settings.notify, result.context));
  if (!list.length) return [];
  const silent = await chimeFor(list.map(messageKey), settings.mailSound);
  // Built for each batch, so the next notification after a language change uses the new language.
  const i18n = createI18n(settings.interfaceLanguage);
  const label = displayLabel(i18n, result.account.label);
  if (list.length > MAX_NOTIFICATIONS) {
    const isShown = await show(notificationId("inbox", result.account.id), {
      type: "basic", iconUrl: ICON, priority: 2, silent, title: i18n.t("status.newMessages", { count: list.length }),
      message: i18n.t("notify.inAccount", { account: label }),
    });
    return isShown ? [] : list;
  }
  const failed: LoadedMessage[] = [];
  for (const m of list) {
    const isShown = await show(notificationId("msg", result.account.id, m.id, m.threadId), {
      type: "basic", iconUrl: ICON, priority: 2, silent, title: m.from.name, message: m.subject, contextMessage: label,
      buttons: [{ title: i18n.t("notify.markRead") }],
    });
    if (!isShown) failed.push(m);
  }
  return failed;
}

/** Remembers the mail this check saw, except messages in `untold`: those count as new again next time. */
async function saveSeen(checked: AccountCheck[], untold: ReadonlySet<LoadedMessage>): Promise<void> {
  // Read now, not before the check: the popup may have shown mail, or an account may be gone, since then.
  const [{ accounts, newest }, known] = await Promise.all([readShared(), readKnown()]);
  const resultFor = (id: string) => checked.find((r) => r.account.id === id);
  const nextKnown: KnownByAccount = Object.fromEntries(accounts.flatMap((a) => {
    const listed = resultFor(a.id)?.listed;
    if (!listed) return known[a.id] ? [[a.id, known[a.id]]] : [];
    const seen = Object.fromEntries(listed.filter((m) => !untold.has(m)).map((m) => [m.id, { automated: isAutomated(m.from.email) }]));
    return [[a.id, withKnown(known[a.id], seen)]];
  }));
  const nextNewest: NewestByAccount = Object.fromEntries(accounts.flatMap((a) => {
    const value = resultFor(a.id)?.newest ?? newest[a.id];
    return value === undefined ? [] : [[a.id, value]];
  }));
  await Promise.all([writeKnown(nextKnown), saveShared({ newest: nextNewest })]);
}

/** Each account keeps its own time, so one that works never hides that another wasn't read. */
async function saveCheckedAt(accounts: Account[], checked: AccountCheck[]): Promise<void> {
  const before = await readCheckedAt();
  const now = Date.now();
  await writeCheckedAt(Object.fromEntries(accounts.flatMap(({ id }) => {
    const at = checked.some((r) => r.account.id === id) ? now : before[id];
    return at === undefined ? [] : [[id, at]];
  })));
}

/** Forgets seen state of mail that is no longer unread. Accounts whose mail wasn't listed this time keep theirs. */
async function pruneGlanced(accounts: Account[], checked: AccountCheck[], glanced: string[]): Promise<void> {
  const lists = checked.flatMap((r) => (r.listed ? [{ prefix: knownKey(r.account.id, ""), ids: r.listed.map((m) => m.id) }] : []));
  const unlisted = accounts.map((a) => knownKey(a.id, "")).filter((prefix) => !lists.some((list) => list.prefix === prefix));
  const isKept = (key: string): boolean => (key.includes(":")
    ? unlisted.some((prefix) => key.startsWith(prefix)) || lists.some(({ prefix, ids }) => key.startsWith(prefix) && ids.includes(gmailId(key)))
    : unlisted.length > 0 || lists.some(({ ids }) => ids.includes(key))); // Legacy session entries.
  if (!glanced.every(isKept)) await writeGlanced(glanced.filter(isKept));
}

async function runCheck(): Promise<AccountCheck[]> {
  const { accounts, settings, snoozed, newest } = await readShared();
  const known = await readKnown();
  const glanced = await readGlanced();
  const resting = await restingAccounts(accounts);
  const results = await Promise.allSettled(accounts.map((a) => resting.has(a.id) ? Promise.reject(new ReconnectError()) : checkAccount(a, known[a.id], newest[a.id], snoozed, glanced)));
  // A storage change schedules a new check. Never publish the old account set over it.
  const connected = await connectedAccounts();
  if (accounts.some((a) => !connected.some((active) => active.id === a.id))) return [];
  const checked = results.flatMap((r, i) => {
    if (r.status === "fulfilled") return [r.value];
    if (!resting.has(accounts[i].id)) console.warn(`Letterglance could not check ${accounts[i].id}: ${(r.reason as Error)?.message}`);
    return [];
  });
  const signedOut = accounts.filter((_, i) => {
    const result = results[i];
    return result.status === "rejected" && result.reason instanceof ReconnectError;
  }).map((a) => a.id);
  await Promise.all([
    trackSignin(signedOut, resting).catch((error: unknown) => console.warn("Letterglance could not follow up on sign-ins", error)),
    checked.length ? saveCheckedAt(connected, checked) : undefined,
  ]);
  if (!checked.length) {
    // Signed out everywhere, the last count is no longer true; after a hiccup it is still the best guess.
    if (results.every((r) => r.status === "rejected" && r.reason instanceof ReconnectError)) await chrome.action.setBadgeText({ text: "" });
    return checked;
  }
  await pruneGlanced(accounts, checked, glanced);
  await chrome.action.setBadgeText({ text: badgeText(badgeCount(settings, checked)) });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  const untold = new Set<LoadedMessage>();
  for (const result of checked) {
    for (const m of await notifyArrivals(result, settings)) untold.add(m);
  }
  // Only now is the mail seen: had the worker stopped earlier, the next check would notify instead.
  await saveSeen(checked, untold);
  await remindDue(checked);
  return checked;
}

let running: Promise<AccountCheck[]> | null = null;
let queued: Promise<AccountCheck[]> | null = null;

function startCheck(): Promise<AccountCheck[]> {
  running = runCheck()
    .catch((error: unknown) => {
      console.warn("Letterglance could not check mail", error);
      return [];
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/**
 * Checks every account. A request made while a check is running gets one more check right after it, since the
 * running one may have read state from before the change (a message just marked read, a new setting).
 */
export function checkMail(): Promise<AccountCheck[]> {
  if (!running) return startCheck();
  queued ??= running.then(() => {
    queued = null;
    return startCheck();
  });
  return queued;
}

/** Reminds the user of a snoozed message, unless it was read elsewhere meanwhile, and ends its snooze. */
async function remind(key: string): Promise<void> {
  const entry = await readSnooze(key);
  if (!entry) return;
  const messageId = gmailId(key);
  const { accounts, settings } = await readShared();
  const account = accounts.find((a) => a.id === entry.accountId);
  // Any other failure keeps the snooze, so a reminder that comes due offline is not lost.
  const message = account ? await loadMessage(messageId, account.id).catch((error: unknown) => {
    if (error instanceof GmailError && error.status === NOT_FOUND) return null;
    throw error;
  }) : null;
  // Snoozed again while Gmail answered.
  if ((await readSnooze(key))?.until !== entry.until) return;
  // In quiet hours the message still comes back to the list, just without a reminder.
  if (account && message?.unread && !inQuietHours(settings)) {
    const i18n = createI18n(settings.interfaceLanguage);
    await chrome.notifications.create(notificationId("msg", account.id, messageId, entry.threadId), {
      type: "basic", iconUrl: ICON, title: message.from.name, message: message.subject,
      contextMessage: i18n.t("notify.snoozedIn", { account: displayLabel(i18n, account.label) }),
      buttons: [{ title: i18n.t("notify.markRead") }],
    });
  }
  await removeSnooze(key);
}

const reminding = new Map<string, Promise<void>>();

/** The alarm and a check can both find a snooze due; they share one reminder. */
function remindOnce(key: string): Promise<void> {
  const current = reminding.get(key) ?? remind(key)
    .catch((error: unknown) => console.warn("Letterglance could not bring back a snoozed message; the next check tries again", error))
    .finally(() => reminding.delete(key));
  reminding.set(key, current);
  return current;
}

/** Catches up on snoozes whose alarm was lost (an extension update drops alarms) or came while Gmail was out of reach. */
async function remindDue(checked: AccountCheck[]): Promise<void> {
  const { snoozed } = await readShared();
  const due = Object.entries(snoozed).filter(([, entry]) => isDue(entry) && checked.some((r) => r.account.id === entry.accountId));
  await Promise.all(due.map(([key]) => remindOnce(key)));
}

/** Brings a snoozed message back when its alarm fires. */
export async function wakeSnoozed(key: string): Promise<void> {
  await remindOnce(key);
  await checkMail();
}

/** A reply the user sent could not be sent, or may not have been (`unsure`). Shown even in quiet hours: it reports the user's own action. */
export async function notifyUnsent(accountId: string, threadId: string | undefined, to: string, unsure: boolean): Promise<void> {
  const { accounts, settings } = await readShared();
  const account = accounts.find((a) => a.id === accountId);
  const i18n = createI18n(settings.interfaceLanguage);
  const title = unsure ? i18n.t("unsent.title", { count: 1 }) : to ? i18n.t("notify.replyToNotSent", { name: to }) : i18n.t("notify.replyNotSent");
  await chrome.notifications.create(notificationId("msg", accountId, "", threadId), {
    type: "basic", iconUrl: ICON, priority: 2, title,
    message: i18n.t(unsure ? "errors.replyUnsure" : "notify.inDrafts"), contextMessage: account && displayLabel(i18n, account.label),
  });
}

/** Replies Chrome closed on before they went out. Like notifyUnsent, shown whatever the notification settings. */
export async function notifyLeftBehind(accountId: string, count: number): Promise<void> {
  const { accounts, settings } = await readShared();
  const account = accounts.find((a) => a.id === accountId);
  if (!account) {
    await forgetUnsent(accountId);
    return;
  }
  const i18n = createI18n(settings.interfaceLanguage);
  await chrome.notifications.create(notificationId("drafts", accountId), {
    type: "basic", iconUrl: ICON, priority: 2, title: i18n.t("unsent.title", { count }),
    message: i18n.t("unsent.detail"), contextMessage: displayLabel(i18n, account.label),
  });
}

/** The toolbar button's tooltip follows the interface language; _locales only covers it until the worker runs. */
export async function updateToolbarTitle(): Promise<void> {
  const { settings } = await readShared();
  await chrome.action.setTitle({ title: createI18n(settings.interfaceLanguage).t("toolbar.open") });
}

export async function openFromNotification(id: string): Promise<void> {
  const { kind, accountId, threadId } = parseNotificationId(id);
  if (kind === "test" || kind === "signin") {
    if (kind === "signin") await chrome.tabs.create({ url: chrome.runtime.getURL("add-account.html?email=" + encodeURIComponent(accountId)) });
    await chrome.notifications.clear(id);
    return;
  }
  const { accounts } = await readShared();
  const account = accounts.find((a) => a.id === accountId);
  const folder = kind === "spam" || kind === "drafts" ? kind : "inbox";
  await chrome.tabs.create({ url: gmailUrl(account, kind === "inbox" ? null : { threadId }, folder) });
  if (kind === "drafts") await forgetUnsent(accountId);
  await chrome.notifications.clear(id);
}

export async function markReadFromNotification(id: string): Promise<void> {
  const { accountId, messageId } = parseNotificationId(id);
  await chrome.notifications.clear(id);
  if (!messageId) return;
  await changeRead(messageId, true, accountId);
  await checkMail();
}

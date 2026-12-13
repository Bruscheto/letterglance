/** Background mail checks: badge, notifications and snooze wake-ups. Runs in the service worker (no DOM). */
import { gmailId, knownKey, messageKey } from "../shared/messageKey.ts";
import { GmailError, changeRead, isAutomated, loadCounts, loadInbox, loadMessage } from "../gmail/client.ts";
import type { Inbox, LoadedMessage } from "../gmail/client.ts";
import { contextFrom, readGlanceCache, readGlanced, refreshGlance, writeGlanced } from "../gmail/glance.ts";
import { shouldNotify, unseenNeeds } from "../shared/glance.ts";
import { BADGE_COLOR, badgeCount, badgeText } from "../shared/badge.ts";
import type { BadgeRow } from "../shared/badge.ts";
import { displayLabel, gmailUrl, inQuietHours } from "../shared/model.ts";
import { connectedAccounts, isSnoozed, readInbox, readKnown, readShared, removeSnooze, saveShared, writeCheckedAt, writeInbox, writeKnown } from "../shared/store.ts";
import type { KnownByAccount, NewestByAccount, SnoozeEntry } from "../shared/store.ts";
import type { Account, GlanceContext, Settings } from "../shared/types.ts";
import { mailSoundPath } from "../shared/mailSound.ts";
import { ReconnectError } from "../shared/errors.ts";
import { createI18n } from "../i18n/index.ts";
import { restingAccounts, trackSignin } from "./health.ts";

const MAX_NOTIFICATIONS = 3;
export const ICON = "icons/icon-128.png";
const FORBIDDEN = 403;
/** Ids already chimed for, so the popup and the worker noticing the same mail chime once. */
const CHIMED_LIMIT = 200;
/** Arrivals noticed within this long of a chime (several accounts in one check) share it. */
const CHIME_GAP_MS = 2000;
/** A notification never waits longer than this for its sound: audio can stall while an output device wakes up. */
const CHIME_TIMEOUT_MS = 1500;

/** Notification ids carry what a click needs: kind|accountId|messageId|threadId. */
type NotificationKind = "msg" | "inbox" | "spam" | "signin" | "test";
export const notificationId = (kind: NotificationKind, ...parts: (string | undefined)[]): string => [kind, ...parts].join("|");
function parseNotificationId(id: string) {
  const [kind, accountId, messageId, threadId] = id.split("|");
  return { kind: kind as NotificationKind, accountId, messageId, threadId };
}

interface AccountCheck extends BadgeRow {
  account: Account;
  known: KnownByAccount[string];
  newest: number | undefined;
  arrived: LoadedMessage[];
  context: GlanceContext;
}

/** Loads the inbox and keeps it as the popup's snapshot, so the popup opens with mail no older than one check. */
async function loadAndCache(accountId: string): Promise<Inbox> {
  try {
    const inbox = await loadInbox(accountId, await readInbox(accountId));
    if (!(await connectedAccounts()).some((a) => a.id === accountId)) throw new Error("Account removed during check");
    await writeInbox(accountId, { ...inbox, updated: Date.now() });
    return inbox;
  } catch (error) {
    // With only the gmail.labels scope Gmail refuses message reads; the counts still drive the badge.
    if (!(error instanceof GmailError && error.status === FORBIDDEN)) throw error;
    return { email: "", total: (await loadCounts(accountId)).unread, messages: [] };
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
  const nextKnown = Object.fromEntries(inbox.messages.map((m) => [m.id, known?.[m.id] ?? { automated: isAutomated(m.from.email) }]));
  const asleep = (id: string) => isSnoozed(snoozed, account.id, id);
  const seen = glanced.filter((key) => !key.includes(":") || key.startsWith(knownKey(account.id, ""))).map(gmailId);
  // Only the newest unread are listed, so reading them brings older unread into the list: those are not new.
  const isNew = (m: LoadedMessage) => !known?.[m.id] && !asleep(m.id) && (newest === undefined || m.receivedAt > newest);
  const received = inbox.messages.map((m) => m.receivedAt);
  const ids = inbox.messages.map((m) => m.id);
  return {
    account,
    unread: Math.max(0, inbox.total - ids.filter(asleep).length),
    people: ids.filter((id) => !asleep(id) && !nextKnown[id].automated).length,
    needs: unseenNeeds(inbox.messages.filter((m) => !asleep(m.id)), context, seen).length,
    known: nextKnown,
    newest: received.length ? Math.max(newest ?? 0, ...received) : newest,
    // Nothing counts as new on an account's first check, so installing never floods notifications. Seen ids are
    // gone after a browser restart, but the newest arrival time is kept, so mail that came meanwhile still notifies.
    arrived: known || newest !== undefined ? inbox.messages.filter(isNew) : [],
    context,
  };
}

async function playMailSound(sound: Settings["mailSound"]): Promise<boolean> {
  try {
    if (!chrome.offscreen) return false;
    if (!(await chrome.offscreen.hasDocument())) {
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

async function notifyArrivals(result: AccountCheck, settings: Settings): Promise<void> {
  if (settings.notify === "off" || !result.account.notify || inQuietHours(settings)) return;
  const list = result.arrived.filter((m) => shouldNotify(m, settings.notify, result.context));
  if (!list.length) return;
  const silent = await chimeFor(list.map(messageKey), settings.mailSound);
  // Built for each batch, so the next notification after a language change uses the new language.
  const i18n = createI18n(settings.interfaceLanguage);
  const label = displayLabel(i18n, result.account.label);
  if (list.length > MAX_NOTIFICATIONS) {
    await chrome.notifications.create(notificationId("inbox", result.account.id), {
      type: "basic", iconUrl: ICON, priority: 2, silent, title: i18n.t("status.newMessages", { count: list.length }),
      message: i18n.t("notify.inAccount", { account: label }),
    });
    return;
  }
  for (const m of list) {
    await chrome.notifications.create(notificationId("msg", result.account.id, m.id, m.threadId), {
      type: "basic", iconUrl: ICON, priority: 2, silent, title: m.from.name, message: m.subject, contextMessage: label,
      buttons: [{ title: i18n.t("notify.markRead") }],
    });
  }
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
  await Promise.all([trackSignin(signedOut, resting), checked.length ? writeCheckedAt(Date.now()) : undefined]);
  if (!checked.length) {
    // Signed out everywhere, the last count is no longer true; after a hiccup it is still the best guess.
    if (results.every((r) => r.status === "rejected" && r.reason instanceof ReconnectError)) await chrome.action.setBadgeText({ text: "" });
    return checked;
  }
  const resultFor = (id: string) => checked.find((r) => r.account.id === id);
  const nextKnown = Object.fromEntries(accounts.map((a) => [a.id, resultFor(a.id)?.known ?? known[a.id] ?? {}]));
  const nextNewest: NewestByAccount = Object.fromEntries(accounts.flatMap((a) => {
    const value = resultFor(a.id)?.newest ?? newest[a.id];
    return value === undefined ? [] : [[a.id, value]];
  }));
  await Promise.all([writeKnown(nextKnown), saveShared({ newest: nextNewest })]);
  // Seen state only matters for mail still unread; accounts that failed this check keep theirs.
  const listed = new Set<string>();
  for (const [accountId, messages] of Object.entries(nextKnown)) {
    for (const id of Object.keys(messages)) {
      listed.add(knownKey(accountId, id));
      listed.add(id); // Legacy session entries.
    }
  }
  if (glanced.some((id) => !listed.has(id))) await writeGlanced(glanced.filter((id) => listed.has(id)));
  await chrome.action.setBadgeText({ text: badgeText(badgeCount(settings, checked)) });
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  for (const result of checked) await notifyArrivals(result, settings);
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

/** Brings a snoozed message back and reminds the user, unless it was read elsewhere meanwhile. */
export async function wakeSnoozed(key: string): Promise<void> {
  const entry = await removeSnooze(key);
  const messageId = gmailId(key);
  if (!entry) return;
  const { accounts, settings } = await readShared();
  const account = accounts.find((a) => a.id === entry.accountId);
  const message = account ? await loadMessage(messageId, account.id).catch(() => null) : null;
  // In quiet hours the message still comes back to the list, just without a reminder.
  if (account && message?.unread && !inQuietHours(settings)) {
    const i18n = createI18n(settings.interfaceLanguage);
    await chrome.notifications.create(notificationId("msg", account.id, messageId, entry.threadId), {
      type: "basic", iconUrl: ICON, title: message.from.name, message: message.subject,
      contextMessage: i18n.t("notify.snoozedIn", { account: displayLabel(i18n, account.label) }),
      buttons: [{ title: i18n.t("notify.markRead") }],
    });
  }
  await checkMail();
}

/** A reply the user sent could not be sent. Shown even in quiet hours: it reports the user's own action. */
export async function notifyUnsent(accountId: string, threadId: string | undefined, to: string): Promise<void> {
  const { accounts, settings } = await readShared();
  const account = accounts.find((a) => a.id === accountId);
  const i18n = createI18n(settings.interfaceLanguage);
  await chrome.notifications.create(notificationId("msg", accountId, "", threadId), {
    type: "basic", iconUrl: ICON, priority: 2, title: to ? i18n.t("notify.replyToNotSent", { name: to }) : i18n.t("notify.replyNotSent"),
    message: i18n.t("notify.inDrafts"), contextMessage: account && displayLabel(i18n, account.label),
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
  await chrome.tabs.create({ url: gmailUrl(account, kind === "inbox" ? null : { threadId }, kind === "spam" ? "spam" : "inbox") });
  await chrome.notifications.clear(id);
}

export async function markReadFromNotification(id: string): Promise<void> {
  const { accountId, messageId } = parseNotificationId(id);
  await chrome.notifications.clear(id);
  if (!messageId) return;
  await changeRead(messageId, true, accountId);
  await checkMail();
}

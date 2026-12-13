/** Lets the user see that background checks run, and tells them when an account stopped being checked. */
import { ICON, chimeFor, notificationId } from "./checker.ts";
import { hasGrant } from "../gmail/auth.ts";
import { displayLabel, inQuietHours } from "../shared/model.ts";
import { connectedAccounts, readShared } from "../shared/store.ts";
import type { Account } from "../shared/types.ts";
import { createI18n } from "../i18n/index.ts";

/** One failed renewal can be a hiccup; after this many checks in a row (about three minutes) the account needs the user. */
const FAILURES_BEFORE_ALERT = 6;
/** After that, asking Google again every check is wasted work: each try loads a hidden sign-in page. */
const RETRY_EVERY_MS = 5 * 60_000;
const FAILURES_KEY = "lg:signinFailures";

interface Failure {
  /** Failed checks in a row. */
  count: number;
  /** When Google was last asked. */
  at: number;
  /** The user was told; not again until the account has worked. */
  told: boolean;
}
type Failures = Record<string, Failure>;

async function readFailures(): Promise<Failures> {
  return ((await chrome.storage.session.get(FAILURES_KEY))[FAILURES_KEY] as Failures | undefined) ?? {};
}

async function alertSignedOut(account: Account, interfaceLanguage: Parameters<typeof createI18n>[0]): Promise<void> {
  const i18n = createI18n(interfaceLanguage);
  await chrome.notifications.create(notificationId("signin", account.id), {
    type: "basic", iconUrl: ICON, priority: 2, title: i18n.t("notify.signedOut", { account: displayLabel(i18n, account.label) }),
    message: i18n.t("notify.signedOutDetail"), contextMessage: account.email,
  });
}

/** Signed-out accounts to leave alone for now. One the user has just signed in to again is checked at once. */
export async function restingAccounts(accounts: Account[]): Promise<Set<string>> {
  const failures = await readFailures();
  const now = Date.now();
  const resting = accounts.filter(({ id }) => {
    const failure = failures[id];
    return failure && failure.count >= FAILURES_BEFORE_ALERT && now - failure.at < RETRY_EVERY_MS;
  });
  const signedIn = await Promise.all(resting.map(({ id }) => hasGrant(id)));
  return new Set(resting.filter((_, i) => !signedIn[i]).map((a) => a.id));
}

/**
 * Counts checks that failed because Google wants the user to sign in again, and says so once per account. Without
 * this, an account whose sign-in ran out goes quiet and looks like an inbox without new mail.
 */
export async function trackSignin(signedOut: string[], resting: ReadonlySet<string>): Promise<void> {
  // Offline, renewing a sign-in fails the same way.
  if (navigator.onLine === false) return;
  const before = await readFailures();
  if (!signedOut.length && !Object.keys(before).length) return;
  const { settings } = await readShared();
  const next: Failures = {};
  for (const account of await connectedAccounts()) {
    if (!signedOut.includes(account.id)) continue;
    const last = before[account.id] ?? { count: 0, at: 0, told: false };
    const failure = resting.has(account.id) ? last : { ...last, count: last.count + 1, at: Date.now() };
    const tell = !failure.told && failure.count >= FAILURES_BEFORE_ALERT && settings.notify !== "off" && account.notify && !inQuietHours(settings);
    next[account.id] = { ...failure, told: failure.told || tell };
    if (tell) await alertSignedOut(account, settings.interfaceLanguage);
  }
  await chrome.storage.session.set({ [FAILURES_KEY]: next });
}

/** Sent from Settings, the same way new mail is, so the user can tell whether notifications get through. */
export async function sendTestNotification(): Promise<void> {
  const { settings } = await readShared();
  const i18n = createI18n(settings.interfaceLanguage);
  const id = notificationId("test", String(Date.now()));
  const silent = await chimeFor([id], settings.mailSound);
  await chrome.notifications.create(id, {
    type: "basic", iconUrl: ICON, priority: 2, silent, title: i18n.t("notify.test"), message: i18n.t("notify.testDetail"),
  });
}

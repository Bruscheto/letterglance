/** Looks through new spam for mail that may be for the user. Runs in the service worker (no DOM). */
import { ICON, chimeFor, notificationId } from "./checker.ts";
import { contextFrom, readGlanceCache } from "../gmail/glance.ts";
import { clearSpamCaches, listSpam, readSpamCache, scanSpam, writeSpamCache } from "../gmail/spam.ts";
import { displayLabel, inQuietHours } from "../shared/model.ts";
import { knownKey } from "../shared/messageKey.ts";
import { spamNotes, spamToNotify } from "../shared/spam.ts";
import { spamNoteText } from "../shared/spamText.ts";
import { readShared, saveShared, updateShared } from "../shared/store.ts";
import type { Account, Settings, SpamMatch } from "../shared/types.ts";
import { createI18n } from "../i18n/index.ts";

const CHECK_EVERY_MS = 15 * 60_000;
/** The alarm that starts the check can fire a moment early. */
const EARLY_MS = 5_000;
/** New messages read per check, once the account's spam has been read in full. */
const MAX_NEW = 25;

async function notifySpam(account: Account, matches: SpamMatch[], settings: Settings): Promise<void> {
  const silent = await chimeFor(matches.map((m) => knownKey(m.accountId, m.id)), settings.mailSound);
  const i18n = createI18n(settings.interfaceLanguage);
  for (const match of matches) {
    const notes = spamNotes(match).map((note) => spamNoteText(i18n, note, match));
    await chrome.notifications.create(notificationId("spam", account.id, match.id, match.threadId), {
      type: "basic", iconUrl: ICON, priority: 2, silent, title: i18n.t("notify.inSpam", { name: match.from.name }),
      message: [match.subject, ...notes].join("\n"), contextMessage: displayLabel(i18n, account.label),
    });
  }
}

async function checkAccount(account: Account): Promise<void> {
  const before = await readSpamCache(account.id);
  if (before && Date.now() - before.at < CHECK_EVERY_MS - EARLY_MS) return;
  const listed = await listSpam(account.id);
  const unchecked = listed.filter((id) => !before?.checked.includes(id));
  const glance = contextFrom(await readGlanceCache(account.id));
  const self = glance.self.length ? glance.self : [account.email.toLowerCase()];
  const results = await scanSpam(before ? unchecked.slice(0, MAX_NEW) : unchecked, account.id, { self, never: glance.never, sent: glance.sent });

  // The user may have removed the account, turned the check off or moved a match while this ran.
  const { accounts, settings, spam } = await readShared();
  if (!settings.checkSpam || !accounts.some((a) => a.id === account.id)) return;
  const latest = await readSpamCache(account.id);
  const found = results.flatMap((r) => (r.match ? [r.match] : []));
  await writeSpamCache(account.id, {
    at: Date.now(),
    checked: [...(latest?.checked ?? []), ...results.map((r) => r.id)].filter((id) => listed.includes(id)),
    matches: [...(latest?.matches ?? []).filter((m) => listed.includes(m.id)), ...found],
  });

  const seen = spam[account.id];
  const mayNotify = settings.notify !== "off" && account.notify && !inQuietHours(settings);
  const tell = mayNotify ? spamToNotify(found, seen, Date.now()) : [];
  const newest = Math.max(seen?.newest ?? (results.length ? 0 : Date.now()), ...results.map((r) => r.receivedAt));
  const strangerAt = tell.some((m) => m.reason === "interview") ? Date.now() : seen?.strangerAt;
  await updateShared("spam", (all) => ({ ...all, [account.id]: { newest, ...(strangerAt === undefined ? {} : { strangerAt }) } }));
  if (tell.length) await notifySpam(account, tell, settings);
}

async function run(readable: string[] | undefined): Promise<void> {
  const { accounts, settings, spam } = await readShared();
  if (!settings.checkSpam) {
    await clearSpamCaches();
    // Turned on again later, the first check starts over without notifying.
    if (Object.keys(spam).length) await saveShared({ spam: {} });
    return;
  }
  for (const account of accounts.filter((a) => !readable || readable.includes(a.id))) {
    await checkAccount(account).catch((error: unknown) => console.warn(`Letterglance could not check spam in ${account.id}`, error));
  }
}

let last: Promise<void> = Promise.resolve();

/**
 * Checks accounts whose last check is 15 minutes old, one run at a time. Cheap to call when nothing is due.
 * `readable` names the accounts the mail check could just read, so a signed-out one isn't tried twice.
 */
export function checkSpam(readable?: string[]): Promise<void> {
  last = last.then(() => run(readable)).catch((error: unknown) => console.warn("Letterglance could not check spam", error));
  return last;
}

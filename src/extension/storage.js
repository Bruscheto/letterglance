import { DEFAULT_SETTINGS } from "../popup/model.js";

/** Keys in chrome.storage.local shared by the popup and the background worker (which has no localStorage). */
export const KEYS = {
  accounts: "lg:accounts",
  settings: "lg:settings",
  snoozed: "lg:snoozed",
  known: "lg:known",
};

const FALLBACK_ACCOUNTS = [{ id: "primary", label: "Gmail", email: "", badge: true, notify: true }];

export async function readShared() {
  const data = await chrome.storage.local.get(Object.values(KEYS));
  return {
    accounts: data[KEYS.accounts]?.length ? data[KEYS.accounts] : FALLBACK_ACCOUNTS,
    settings: { ...DEFAULT_SETTINGS, ...data[KEYS.settings] },
    snoozed: data[KEYS.snoozed] ?? {},
    known: data[KEYS.known] ?? {},
  };
}

export function writeShared(patch) {
  return chrome.storage.local.set(patch);
}

/**
 * Snoozed messages stay unread in Gmail; Letterglance hides them until `until`, then an alarm brings them back.
 * @param {{ id: string, accountId: string, threadId?: string, subject: string, from: { name: string } }} message
 */
export async function addSnooze(message, until) {
  const { snoozed } = await readShared();
  const entry = { accountId: message.accountId, threadId: message.threadId, subject: message.subject, from: message.from.name, until };
  await writeShared({ [KEYS.snoozed]: { ...snoozed, [message.id]: entry } });
  await chrome.alarms.create("snooze:" + message.id, { when: until });
}

export async function removeSnooze(id) {
  const { snoozed } = await readShared();
  const { [id]: removed, ...rest } = snoozed;
  await writeShared({ [KEYS.snoozed]: rest });
  await chrome.alarms.clear("snooze:" + id);
  return removed;
}

/**
 * The single source of truth for state shared by the popup, the background worker and the sign-in pages.
 *
 * What is kept where:
 * - chrome.storage.local (on disk): account addresses and names, settings, sign-in progress, the newest arrival
 *   time per account (inbox and spam), and snoozes. No message content, with one exception: a snooze keeps the message and
 *   thread ids with its wake time (never sender or subject), since it has to outlast a browser restart. While a reply
 *   waits to be sent, a mark naming only its account is kept too (shared/outbox.ts).
 * - chrome.storage.session (memory, cleared when the browser closes): inbox snapshots with senders, subjects
 *   and previews, opened message bodies, ids of unread mail already seen, the glance's sender lookups and seen
 *   ids (gmail/glance.ts), and OAuth tokens (gmail/auth.ts).
 */
import { gmailId, knownKey, messageKey } from "./messageKey.ts";
import { ACCOUNT_COLORS, defaultLabel, withSettingsDefaults } from "./model.ts";
import type { SpamSeen } from "./spam.ts";
import type { Account, AccountColor, Message, MessageBody, Settings } from "./types.ts";

/** Only ids and the wake time: the reminder fetches the sender and subject from Gmail when it fires. */
export interface SnoozeEntry {
  accountId: string;
  threadId?: string;
  until: number;
}

/** Message ids already seen unread per account, so only genuinely new mail notifies. Kept in session memory. */
export type KnownByAccount = Record<string, Record<string, { automated: boolean }>>;
/** Newest receivedAt the worker has seen per account. Older mail that resurfaces (once newer mail is read) is not new. */
export type NewestByAccount = Record<string, number>;

export interface SigninState {
  startedAt: number;
  error: string | null;
}

export interface InboxSnapshot {
  email: string;
  total: number;
  messages: Message[];
  updated: number;
}

export interface SharedState {
  accounts: Account[];
  settings: Settings;
  snoozed: Record<string, SnoozeEntry>;
  newest: NewestByAccount;
  signin: SigninState;
  /** When each account's spam was last checked and told about. */
  spam: Record<string, SpamSeen>;
}

/** Fields kept as one storage value each. Snoozes are kept one key per message instead (see below). */
type StoredField = Exclude<keyof SharedState, "snoozed">;
type StoredState = Pick<SharedState, StoredField>;

const FIELD_KEYS: Record<StoredField, string> = {
  accounts: "lg:accounts",
  settings: "lg:settings",
  newest: "lg:newest",
  signin: "lg:signin",
  spam: "lg:spamSeen",
};
const MIGRATED_KEY = "lg:migrated";
/** Seen ids: in session memory now, on disk in older versions. */
const KNOWN_KEY = "lg:known";
/** Where versions before per-message snooze keys kept every snooze in one object. */
const LEGACY_SNOOZED_KEY = "lg:snoozed";
// One key per snoozed message, so adding or removing one snooze can never overwrite another, even when the
// popup and the worker write at the same moment.
const SNOOZE_PREFIX = "lg:snooze:";
const snoozeKey = (messageId: string): string => SNOOZE_PREFIX + messageId;
const isSnoozeKey = (key: string): boolean => key.startsWith(SNOOZE_PREFIX);

/** True when a chrome.storage change touches any of these shared fields. */
export function touchesShared(changes: Record<string, unknown>, fields: (keyof SharedState)[]): boolean {
  return fields.some((field) => (field === "snoozed" ? Object.keys(changes).some(isSnoozeKey) : FIELD_KEYS[field] in changes));
}
export const inboxKey = (accountId: string): string => "lg:inbox:" + accountId;

/** The id versions before 0.3.0 gave the account signed in to Chrome. Accounts now use their address. */
const CHROME_ACCOUNT_ID = "primary";
const DEFAULT_SIGNIN: SigninState = { startedAt: 0, error: null };

function withDefaults(field: StoredField, value: unknown): StoredState[StoredField] {
  switch (field) {
    case "accounts":
      // moveChromeAccount gives this one its address; until then nothing can sign in to it.
      return Array.isArray(value) ? (value as Account[]).filter((a) => a.id !== CHROME_ACCOUNT_ID) : [];
    case "settings":
      return withSettingsDefaults(value);
    case "signin":
      return { ...DEFAULT_SIGNIN, ...(value as Partial<SigninState> | undefined) };
    default:
      return (value as Record<string, never> | undefined) ?? {};
  }
}

const FIELDS = Object.keys(FIELD_KEYS) as StoredField[];

function snoozedFrom(data: Record<string, unknown>): Record<string, SnoozeEntry> {
  return Object.fromEntries(Object.entries(data).filter(([key]) => isSnoozeKey(key))
    .map(([key, entry]) => [key.slice(SNOOZE_PREFIX.length), entry as SnoozeEntry]));
}

/** Recheck after slow background reads, which can outlive an account removal. */
export async function connectedAccounts(): Promise<Account[]> {
  const key = FIELD_KEYS.accounts;
  return withDefaults("accounts", (await chrome.storage.local.get(key))[key]) as Account[];
}

export async function readShared(): Promise<SharedState> {
  // Everything in local storage is small (no mail content), and snoozes can only be found by their prefix.
  const data = await chrome.storage.local.get(null);
  const stored = Object.fromEntries(FIELDS.map((field) => [field, withDefaults(field, data[FIELD_KEYS[field]])])) as unknown as StoredState;
  return { ...stored, snoozed: snoozedFrom(data) };
}

export function saveShared(patch: Partial<StoredState>): Promise<void> {
  const entries = Object.entries(patch).map(([field, value]) => [FIELD_KEYS[field as StoredField], value]);
  return chrome.storage.local.set(Object.fromEntries(entries));
}

/** Read-modify-write of one field. Contexts rarely write the same field at once, so last write wins is acceptable. */
export async function updateShared<K extends StoredField>(field: K, change: (value: StoredState[K]) => StoredState[K]): Promise<StoredState[K]> {
  const current = (await readShared())[field];
  const next = change(current);
  await saveShared({ [field]: next } as Partial<StoredState>);
  return next;
}

/** Calls back with the fields that changed, in any extension context. Returns an unsubscribe function. */
export function subscribeShared(onChange: (changed: Partial<SharedState>) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "local") return;
    const changed = FIELDS.filter((field) => FIELD_KEYS[field] in changes)
      .map((field) => [field, withDefaults(field, changes[FIELD_KEYS[field]].newValue)]);
    if (changed.length) onChange(Object.fromEntries(changed) as Partial<SharedState>);
    if (Object.keys(changes).some(isSnoozeKey)) {
      chrome.storage.local.get(null)
        .then((data) => onChange({ snoozed: snoozedFrom(data) }))
        .catch((error: unknown) => console.warn("Letterglance could not read snoozed mail", error));
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

// ---- Account list: pure changes, so the rules are testable without Chrome. ----

const sameEmail = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

function nextColor(accounts: Account[]): AccountColor {
  return ACCOUNT_COLORS.find((color) => !accounts.some((a) => a.color === color)) ?? ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length];
}

/** Adds an account by address; a duplicate of an existing account is ignored. */
export function withAddedAccount(accounts: Account[], email: string): Account[] {
  if (accounts.some((a) => sameEmail(a.email, email))) return accounts;
  return [...accounts, { id: email, email, label: defaultLabel(email), color: nextColor(accounts), badge: true, notify: true }];
}

export function withoutAccount(accounts: Account[], id: string): Account[] {
  return accounts.filter((a) => a.id !== id);
}

export function withAccountPatch(accounts: Account[], id: string, patch: Partial<Account>): Account[] {
  const { id: ignoredId, email: ignoredEmail, ...editable } = patch;
  return accounts.map((a) => (a.id === id ? { ...a, ...editable } : a));
}

export function withAccountMoved(accounts: Account[], id: string, delta: number): Account[] {
  const from = accounts.findIndex((a) => a.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= accounts.length) return accounts;
  const without = accounts.filter((a) => a.id !== id);
  return [...without.slice(0, to), accounts[from], ...without.slice(to)];
}

// ---- Inbox snapshots: kept in memory per account so the popup opens with mail already on screen. ----

/** Bump when the shape of cached mail changes: older copies are then ignored instead of breaking the popup. */
const CACHE_VERSION = 3;
const BODIES_KEY = "lg:bodies";
const STARRED_KEY = "lg:starred";
/** The inbox as it last looked, painted by public/boot.js while the popup's code loads. */
export const PAINT_KEY = "lg:paint";

interface Versioned {
  version?: number;
}

function inboxFrom(value: unknown): InboxSnapshot | null {
  const stored = value as (InboxSnapshot & Versioned) | undefined;
  if (stored?.version !== CACHE_VERSION || !Array.isArray(stored.messages)) return null;
  const { version, ...snapshot } = stored;
  return snapshot;
}

export async function readInbox(accountId: string): Promise<InboxSnapshot | null> {
  const key = inboxKey(accountId);
  return inboxFrom((await chrome.storage.session.get(key))[key]);
}

/** Calls back with every inbox snapshot written, in any extension context. Returns an unsubscribe function. */
export function subscribeInboxes(onChange: (accountId: string, snapshot: InboxSnapshot) => void): () => void {
  const prefix = inboxKey("");
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area !== "session") return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      const snapshot = key.startsWith(prefix) ? inboxFrom(newValue) : null;
      if (snapshot) onChange(key.slice(prefix.length), snapshot);
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function writeInbox(accountId: string, snapshot: InboxSnapshot): Promise<void> {
  return chrome.storage.session.set({ [inboxKey(accountId)]: { ...snapshot, version: CACHE_VERSION } });
}

/** Avoid copying cached bodies and inboxes just to find keys. Older Chrome versions lack getKeys. */
export async function sessionKeys(): Promise<string[]> {
  const session = chrome.storage.session;
  return session.getKeys ? session.getKeys() : Object.keys(await session.get(null));
}

/** Forgets cached mail (snapshots and bodies) but keeps sign-in tokens; Gmail fills it again on the next load. */
export async function clearMailCache(): Promise<void> {
  const keys = (await sessionKeys())
    .filter((key) => key.startsWith("lg:inbox:") || key.startsWith("lg:glance") || [BODIES_KEY, PAINT_KEY, STARRED_KEY].includes(key));
  if (keys.length) await chrome.storage.session.remove(keys);
}

export async function removeInbox(accountId: string): Promise<void> {
  const [known, starred] = await Promise.all([readKnown(), readStarred()]);
  delete known[accountId];
  await Promise.all([
    chrome.storage.session.remove([inboxKey(accountId), PAINT_KEY]),
    writeKnown(known),
    starred && writeStarred({ ...starred, messages: starred.messages.filter((m) => m.accountId !== accountId) }),
  ]);
}

export function writePaint(html: string | null): Promise<void> {
  return html === null ? chrome.storage.session.remove(PAINT_KEY) : chrome.storage.session.set({ [PAINT_KEY]: html });
}

const CHECKED_AT_KEY = "lg:checkedAt";

/** When the background worker last read each account's mail. An account it hasn't read since Chrome started is absent. */
export type CheckedAt = Record<string, number>;

const checkedAtFrom = (value: unknown): CheckedAt => (value && typeof value === "object" ? (value as CheckedAt) : {});

export async function readCheckedAt(): Promise<CheckedAt> {
  return checkedAtFrom((await chrome.storage.session.get(CHECKED_AT_KEY))[CHECKED_AT_KEY]);
}

export function writeCheckedAt(checkedAt: CheckedAt): Promise<void> {
  return chrome.storage.session.set({ [CHECKED_AT_KEY]: checkedAt });
}

/** What Settings says about background checks: the account read longest ago, named only when the others are ahead of it. */
export function checkStatus(accounts: Account[], checkedAt: CheckedAt): { at: number | null; behind: Account | null } {
  const times = accounts.map((a) => checkedAt[a.id] ?? 0);
  const oldest = Math.min(...times);
  const isBehind = oldest < Math.max(...times);
  return { at: accounts.length && oldest ? oldest : null, behind: isBehind ? accounts[times.indexOf(oldest)] : null };
}

/** Calls back when a background check finishes. Returns an unsubscribe function. */
export function subscribeCheckedAt(onChange: (checkedAt: CheckedAt) => void): () => void {
  const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "session" && changes[CHECKED_AT_KEY]) onChange(checkedAtFrom(changes[CHECKED_AT_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export async function readKnown(): Promise<KnownByAccount> {
  const stored = (await chrome.storage.session.get(KNOWN_KEY))[KNOWN_KEY];
  return stored && typeof stored === "object" ? (stored as KnownByAccount) : {};
}

export function writeKnown(known: KnownByAccount): Promise<void> {
  return chrome.storage.session.set({ [KNOWN_KEY]: known });
}

/** Ids kept per account after their mail left the unread list. */
const MAX_KNOWN_READ = 500;

/** Adds the unread mail listed now. Mail read since stays known, so marking it unread again doesn't make it new. */
export function withKnown(before: KnownByAccount[string] | undefined, listed: KnownByAccount[string]): KnownByAccount[string] {
  const read = Object.entries(before ?? {}).filter(([id]) => !(id in listed)).slice(-MAX_KNOWN_READ);
  return { ...Object.fromEntries(read), ...listed };
}

// ---- Starred mail: kept in memory so the Starred list opens with mail on screen, then refreshes. ----

export interface ListSnapshot {
  messages: Message[];
  /** Accounts with older mail than these. */
  more?: string[];
  updated: number;
}

export async function readStarred(): Promise<ListSnapshot | null> {
  const stored = (await chrome.storage.session.get(STARRED_KEY))[STARRED_KEY] as (ListSnapshot & Versioned) | undefined;
  if (stored?.version !== CACHE_VERSION || !Array.isArray(stored.messages)) return null;
  return { messages: stored.messages, more: stored.more, updated: stored.updated };
}

/** Takes messages (by messageKey) out of the kept Starred list. */
export async function dropStarred(keys: string[]): Promise<void> {
  const starred = await readStarred();
  if (!starred?.messages.some((m) => keys.includes(messageKey(m)))) return;
  await writeStarred({ ...starred, messages: starred.messages.filter((m) => !keys.includes(messageKey(m))) });
}

/** Keeps the Starred list to show at once, but makes the next popup ask Gmail again: a star just changed. */
export async function expireStarred(): Promise<void> {
  const starred = await readStarred();
  if (starred) await writeStarred({ ...starred, updated: 0 });
}

export function writeStarred(snapshot: ListSnapshot): Promise<void> {
  return chrome.storage.session.set({ [STARRED_KEY]: { ...snapshot, version: CACHE_VERSION } });
}

// ---- Message bodies: kept in memory so a message opened before shows at once. ----

export type Bodies = Record<string, MessageBody>;

export async function readBodies(): Promise<Bodies> {
  const stored = (await chrome.storage.session.get(BODIES_KEY))[BODIES_KEY] as ({ bodies?: Bodies } & Versioned) | undefined;
  return stored?.version === CACHE_VERSION && stored.bodies ? stored.bodies : {};
}

export function writeBodies(bodies: Bodies): Promise<void> {
  return chrome.storage.session.set({ [BODIES_KEY]: { version: CACHE_VERSION, bodies } });
}

/**
 * Brings data older versions kept on disk up to date: drops message content (inbox snapshots, seen ids, snoozed
 * subjects and senders) and moves the single snooze object to one key per message.
 */
export async function dropStoredMailContent(): Promise<void> {
  const everything = await chrome.storage.local.get(null);
  const stale = Object.keys(everything).filter((key) => key.startsWith("lg:inbox:") || key === KNOWN_KEY);
  if (stale.length) await chrome.storage.local.remove(stale);
  const legacy = everything[LEGACY_SNOOZED_KEY] as Record<string, SnoozeEntry> | undefined;
  if (legacy) {
    const idsOnly = Object.entries(legacy).map(([id, { accountId, threadId, until }]) => [snoozeKey(id), { accountId, threadId, until }]);
    await chrome.storage.local.set(Object.fromEntries(idsOnly));
    await chrome.storage.local.remove(LEGACY_SNOOZED_KEY);
  }
}

/**
 * Gives the account versions before 0.3.0 read through Chrome's own sign-in its address as id, like every other
 * account, along with its snoozes and newest arrival time. Cached mail needs no move: an update clears session
 * memory. The account list is saved last, so an interrupted move runs again.
 */
export async function moveChromeAccount(): Promise<void> {
  const accountsKey = FIELD_KEYS.accounts;
  const stored = (await chrome.storage.local.get(accountsKey))[accountsKey];
  const accounts = Array.isArray(stored) ? (stored as Account[]) : [];
  const chromeAccount = accounts.find((a) => a.id === CHROME_ACCOUNT_ID);
  if (!chromeAccount) return;
  await dropStoredMailContent(); // Puts the oldest snoozes in their own keys first.

  const { email } = chromeAccount;
  const others = withoutAccount(accounts, CHROME_ACCOUNT_ID);
  const sameAccount = others.find((a) => sameEmail(a.email, email));
  const id = sameAccount?.id ?? email;
  const { snoozed, newest } = await readShared();
  for (const [key, { accountId, threadId, until }] of Object.entries(snoozed)) {
    if (accountId !== CHROME_ACCOUNT_ID) continue;
    // Versions that saved a Chrome placeholder never knew its address, so there is no account to snooze for.
    if (id) await addSnooze({ id: gmailId(key), accountId: id, threadId }, until);
    await removeSnooze(key);
  }
  const { [CHROME_ACCOUNT_ID]: arrival, ...arrivals } = newest;
  const isMoved = Boolean(email) && !sameAccount;
  await saveShared({
    newest: isMoved && arrival !== undefined ? { ...arrivals, [id]: arrival } : arrivals,
    accounts: isMoved ? accounts.map((a) => (a === chromeAccount ? { ...a, id } : a)) : others,
  });
}

// ---- Snooze: mail stays unread in Gmail; Letterglance hides it until an alarm brings it back. ----

/** Older snoozes use the bare Gmail ID. Check their owner before touching mail. */
export function snoozeOf(entries: SharedState["snoozed"], accountId: string, id: string): SnoozeEntry | undefined {
  return entries[knownKey(accountId, id)] ?? (entries[id]?.accountId === accountId ? entries[id] : undefined);
}

export const isDue = (entry: SnoozeEntry): boolean => entry.until <= Date.now();

/** Hidden until its time comes, even if Chrome lost the alarm that would have brought it back. */
export function isSnoozed(entries: SharedState["snoozed"], accountId: string, id: string): boolean {
  const entry = snoozeOf(entries, accountId, id);
  return Boolean(entry && !isDue(entry));
}

const snoozeAlarm = (messageId: string): string => "snooze:" + messageId;
export const snoozedIdFromAlarm = (name: string): string | null => (name.startsWith("snooze:") ? name.slice("snooze:".length) : null);

export async function addSnooze(message: Pick<Message, "id" | "accountId" | "threadId">, until: number): Promise<void> {
  const entry: SnoozeEntry = { accountId: message.accountId, threadId: message.threadId, until };
  const key = messageKey(message);
  await chrome.storage.local.set({ [snoozeKey(key)]: entry });
  await chrome.alarms.create(snoozeAlarm(key), { when: until });
}

export async function readSnooze(messageId: string): Promise<SnoozeEntry | undefined> {
  const key = snoozeKey(messageId);
  return (await chrome.storage.local.get(key))[key] as SnoozeEntry | undefined;
}

export async function removeSnooze(messageId: string): Promise<SnoozeEntry | undefined> {
  const removed = await readSnooze(messageId);
  await chrome.storage.local.remove(snoozeKey(messageId));
  await chrome.alarms.clear(snoozeAlarm(messageId));
  return removed;
}

// ---- One-time move from the popup's old localStorage keys (only the popup can read them). ----

const LEGACY_KEYS = ["accountMeta", "settings", "primaryEmail", "signinStartedAt", "signinChoice", "signinError", "selectedInbox", "webClientId"];
const LEGACY_PREFIXES = ["account:", "inbox:"];

interface LegacyMeta {
  label?: string;
  color?: string;
  order?: number;
  badge?: boolean;
  notify?: boolean;
}

function parseLegacy<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

export function legacyAccounts(storage: Storage): Account[] {
  const keys = Object.keys(storage);
  const primaryEmail = storage.getItem("primaryEmail") || parseLegacy<{ email?: string }>(storage, "inbox:primary")?.email || "";
  const meta = parseLegacy<Record<string, LegacyMeta>>(storage, "accountMeta") ?? {};
  const added = keys.filter((k) => k.startsWith("account:")).map((k) => k.slice("account:".length))
    .filter((email) => !sameEmail(email, primaryEmail));
  return (primaryEmail ? [CHROME_ACCOUNT_ID, ...added] : added)
    .map((id, index) => {
      const m = meta[id] ?? {};
      const email = id === CHROME_ACCOUNT_ID ? primaryEmail : id;
      const color = ACCOUNT_COLORS.find((c) => c === m.color) ?? ACCOUNT_COLORS[index % ACCOUNT_COLORS.length];
      const account: Account = { id: email, email, label: m.label || defaultLabel(email), color, badge: m.badge !== false, notify: m.notify !== false };
      return { account, order: m.order ?? index };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ account }) => account);
}

/** Old mail content on disk is dropped by the worker on install and startup, so the popup never waits for it. */
export async function migrateLegacyStorage(storage: Storage = localStorage): Promise<void> {
  const legacyKeys = Object.keys(storage).filter((k) => LEGACY_KEYS.includes(k) || LEGACY_PREFIXES.some((p) => k.startsWith(p)));
  if (!legacyKeys.length) return;
  if (!(await chrome.storage.local.get(MIGRATED_KEY))[MIGRATED_KEY]) {
    await saveShared({
      accounts: legacyAccounts(storage),
      settings: withSettingsDefaults(parseLegacy<Partial<Settings>>(storage, "settings")),
    });
    await chrome.storage.local.set({ [MIGRATED_KEY]: true });
  }
  legacyKeys.forEach((k) => storage.removeItem(k));
}

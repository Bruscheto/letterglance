import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dropStoredMailContent, legacyAccounts, migrateLegacyStorage, moveChromeAccount, readShared, withAccountMoved, withAccountPatch, withAddedAccount, withoutAccount,
} from "../../src/shared/store.ts";
import type { Account } from "../../src/shared/types.ts";

const me: Account = { id: "me@gmail.com", email: "me@gmail.com", label: "me", color: "blue", badge: true, notify: true };
/** How versions before 0.3.0 stored the account signed in to Chrome. */
const chromeAccount: Account = { ...me, id: "primary", label: "Home", color: "violet", notify: false };

test("adding an account picks an unused color and ignores duplicates", () => {
  const added = withAddedAccount([me], "work@nyu.edu");
  assert.deepEqual(added.map((a) => [a.id, a.label, a.color]), [["me@gmail.com", "me", "blue"], ["work@nyu.edu", "Nyu", "green"]]);
  assert.equal(withAddedAccount(added, "WORK@nyu.edu"), added);
  assert.equal(withAddedAccount(added, "me@gmail.com"), added);
});

test("either account can be removed but ids and addresses cannot be edited", () => {
  const list = withAddedAccount([me], "a@b.com");
  const remaining = withoutAccount(list, me.id);
  assert.deepEqual(remaining, [list[1]]);
  assert.deepEqual(withoutAccount(list, "a@b.com"), [me]);
  const patched = withAccountPatch(list, "a@b.com", { id: "x", email: "x@y.com", label: "Side", color: "violet" });
  assert.deepEqual(patched[1], { ...list[1], label: "Side", color: "violet" });
});

test("moving an account stays within the list", () => {
  const list = withAddedAccount(withAddedAccount([me], "a@b.com"), "c@d.com");
  assert.deepEqual(withAccountMoved(list, "c@d.com", -2).map((a) => a.id), ["c@d.com", me.id, "a@b.com"]);
  assert.equal(withAccountMoved(list, me.id, -1), list);
  assert.equal(withAccountMoved(list, "missing", 1), list);
});

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  [name: string]: unknown;
  constructor(entries: Record<string, string>) {
    Object.entries(entries).forEach(([k, v]) => this.setItem(k, v));
  }
  get length() { return this.data.size; }
  clear() { [...this.data.keys()].forEach((k) => this.removeItem(k)); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); delete this[key]; }
  setItem(key: string, value: string) { this.data.set(key, value); this[key] = value; }
}

const legacy = () => new MemoryStorage({
  primaryEmail: "me@gmail.com",
  "account:work@nyu.edu": "work@nyu.edu",
  "account:me@gmail.com": "me@gmail.com",
  accountMeta: JSON.stringify({ "work@nyu.edu": { label: "NYU", color: "amber", order: 0, notify: false }, primary: { order: 1, color: "nope" } }),
  settings: JSON.stringify({ theme: "dark" }),
  "inbox:primary": "{}",
  signinStartedAt: "123",
  unrelated: "keep",
});

test("legacy accounts keep their order, names and switches; bad colors fall back", () => {
  assert.deepEqual(legacyAccounts(legacy()), [
    { id: "work@nyu.edu", email: "work@nyu.edu", label: "NYU", color: "amber", badge: true, notify: false },
    me,
  ]);
});

function fakeLocalStorageArea(local: Record<string, unknown>, alarms: Record<string, number> = {}): void {
  globalThis.chrome = {
    alarms: {
      create: async (name: string, { when }: { when: number }) => void Object.assign(alarms, { [name]: when }),
      clear: async (name: string) => delete alarms[name],
    },
    storage: {
      local: {
        get: async (keys: string | string[] | null) =>
          (keys === null ? { ...local } : Object.fromEntries([keys].flat().filter((k) => k in local).map((k) => [k, local[k]]))),
        set: async (patch: Record<string, unknown>) => void Object.assign(local, patch),
        remove: async (keys: string | string[]) => [keys].flat().forEach((k) => delete local[k]),
      },
    },
  } as unknown as typeof chrome;
}

test("older settings alone connect no account", async () => {
  assert.deepEqual(legacyAccounts(new MemoryStorage({ settings: "{}" })), []);
  const manual = legacyAccounts(new MemoryStorage({ "account:work@nyu.edu": "work@nyu.edu" }));
  assert.deepEqual(manual.map((a) => a.id), ["work@nyu.edu"]);
});

test("migration moves legacy state into chrome.storage.local once and clears the old keys", async () => {
  const local: Record<string, unknown> = {};
  fakeLocalStorageArea(local);
  const storage = legacy();
  await migrateLegacyStorage(storage);
  const shared = await readShared();
  assert.deepEqual(shared.accounts.map((a) => a.id), ["work@nyu.edu", "me@gmail.com"]);
  assert.equal(shared.settings.theme, "dark");
  assert.equal(shared.settings.size, "medium");
  assert.deepEqual(Object.keys(storage).filter((k) => !["data"].includes(k)), ["unrelated"]);

  const connected = withAddedAccount([], "me@gmail.com");
  local["lg:accounts"] = connected;
  await migrateLegacyStorage(legacy());
  assert.deepEqual((await readShared()).accounts, connected, "a second run changes nothing");
});

test("message content older versions kept on disk is removed; snooze times move to one key each", async () => {
  const local: Record<string, unknown> = {
    "lg:inbox:primary": { messages: [{ subject: "Private" }] },
    "lg:inbox:work@nyu.edu": { messages: [] },
    "lg:snoozed": { m1: { accountId: "primary", threadId: "t1", until: 5, subject: "Private", from: "Priya" } },
    "lg:settings": { theme: "dark" },
    "lg:known": { primary: { m2: { automated: false } } },
  };
  fakeLocalStorageArea(local);
  await dropStoredMailContent();
  assert.deepEqual(Object.keys(local).sort(), ["lg:settings", "lg:snooze:m1"]);
  assert.deepEqual(local["lg:snooze:m1"], { accountId: "primary", threadId: "t1", until: 5 });
  assert.deepEqual((await readShared()).snoozed, { m1: { accountId: "primary", threadId: "t1", until: 5 } });
});

test("the account read through Chrome gets its address as id and keeps its choices and snoozes", async () => {
  const work = withAddedAccount([], "work@nyu.edu")[0];
  const local: Record<string, unknown> = {
    "lg:accounts": [work, chromeAccount],
    "lg:newest": { primary: 7, "work@nyu.edu": 3 },
    "lg:snooze:primary:m1": { accountId: "primary", threadId: "t1", until: 50 },
    "lg:snooze:m2": { accountId: "primary", threadId: "t2", until: 60 }, // before ids were scoped by account
    "lg:snooze:work%40nyu.edu:m1": { accountId: "work@nyu.edu", threadId: "t9", until: 70 },
  };
  const alarms: Record<string, number> = { check: 1, "snooze:primary:m1": 50, "snooze:m2": 60, "snooze:work%40nyu.edu:m1": 70 };
  fakeLocalStorageArea(local, alarms);
  await moveChromeAccount();
  const shared = await readShared();
  assert.deepEqual(shared.accounts, [work, { ...chromeAccount, id: "me@gmail.com" }]);
  assert.deepEqual(shared.newest, { "me@gmail.com": 7, "work@nyu.edu": 3 });
  assert.deepEqual(shared.snoozed, {
    "me%40gmail.com:m1": { accountId: "me@gmail.com", threadId: "t1", until: 50 },
    "me%40gmail.com:m2": { accountId: "me@gmail.com", threadId: "t2", until: 60 },
    "work%40nyu.edu:m1": { accountId: "work@nyu.edu", threadId: "t9", until: 70 },
  });
  assert.deepEqual(alarms, { check: 1, "snooze:me%40gmail.com:m1": 50, "snooze:me%40gmail.com:m2": 60, "snooze:work%40nyu.edu:m1": 70 });

  const moved = structuredClone(local);
  await moveChromeAccount();
  assert.deepEqual(local, moved, "a second run changes nothing");
});

test("an address connected both ways becomes one account that owns the snoozes", async () => {
  const added = { ...me, id: "Me@gmail.com", email: "Me@gmail.com", label: "Added" };
  fakeLocalStorageArea({
    "lg:accounts": [chromeAccount, added], "lg:newest": { primary: 7, "Me@gmail.com": 3 },
    "lg:snoozed": { m1: { accountId: "primary", threadId: "t1", until: 50 } }, // one object, before per-message keys
  });
  await moveChromeAccount();
  const shared = await readShared();
  assert.deepEqual(shared.accounts, [added]);
  assert.deepEqual(shared.newest, { "Me@gmail.com": 3 });
  assert.deepEqual(shared.snoozed, { "Me%40gmail.com:m1": { accountId: "Me@gmail.com", threadId: "t1", until: 50 } });
});

test("a Chrome placeholder that never signed in is dropped", async () => {
  const local: Record<string, unknown> = { "lg:accounts": [{ ...chromeAccount, email: "" }, me], "lg:newest": {} };
  fakeLocalStorageArea(local);
  await moveChromeAccount();
  assert.deepEqual(local["lg:accounts"], [me]);
});

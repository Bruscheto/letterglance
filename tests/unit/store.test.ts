import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dropStoredMailContent, legacyAccounts, migrateLegacyStorage, readShared, saveShared, withChromeAccount, withAccountMoved, withAccountPatch, withAddedAccount, withPrimaryEmail, withoutAccount,
} from "../../src/shared/store.ts";
import type { Account } from "../../src/shared/types.ts";

const primary: Account = { id: "primary", email: "", label: "Chrome account", color: "blue", badge: true, notify: true };

test("adding an account picks an unused color and ignores duplicates, including the Chrome account", () => {
  const withPrimary = withPrimaryEmail([primary], "me@gmail.com");
  const added = withAddedAccount(withPrimary, "work@nyu.edu");
  assert.deepEqual(added.map((a) => [a.id, a.label, a.color]), [["primary", "me", "blue"], ["work@nyu.edu", "Nyu", "green"]]);
  assert.equal(withAddedAccount(added, "WORK@nyu.edu"), added);
  assert.equal(withAddedAccount(added, "me@gmail.com"), added);
});

test("either account can be removed but ids and addresses cannot be edited", () => {
  const list = withAddedAccount([primary], "a@b.com");
  const remaining = withoutAccount(list, "primary");
  assert.deepEqual(remaining, [list[1]]);
  assert.equal(withPrimaryEmail(remaining, "a@b.com"), remaining);
  assert.deepEqual(withoutAccount(list, "a@b.com"), [primary]);
  const patched = withAccountPatch(list, "a@b.com", { id: "x", email: "x@y.com", label: "Side", color: "violet" });
  assert.deepEqual(patched[1], { ...list[1], label: "Side", color: "violet" });
});

test("moving an account stays within the list", () => {
  const list = withAddedAccount(withAddedAccount([primary], "a@b.com"), "c@d.com");
  assert.deepEqual(withAccountMoved(list, "c@d.com", -2).map((a) => a.id), ["c@d.com", "primary", "a@b.com"]);
  assert.equal(withAccountMoved(list, "primary", -1), list);
  assert.equal(withAccountMoved(list, "missing", 1), list);
});

test("learning the Chrome address names the account unless the user renamed it, and drops an added copy", () => {
  const list = withAddedAccount([primary], "me@gmail.com");
  assert.deepEqual(withPrimaryEmail(list, "me@gmail.com").map((a) => [a.id, a.label]), [["primary", "me"]]);
  const renamed = [{ ...primary, label: "Home" }];
  assert.equal(withPrimaryEmail(renamed, "me@gmail.com")[0].label, "Home");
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
    { id: "primary", email: "me@gmail.com", label: "me", color: "blue", badge: true, notify: true },
  ]);
});

function fakeLocalStorageArea(local: Record<string, unknown>): void {
  globalThis.chrome = {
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

test("Chrome is added only after explicit sign-in and stays removed across reads", async () => {
  fakeLocalStorageArea({});
  const initial = (await readShared()).accounts;
  assert.deepEqual(initial, []);
  const email = "me@gmail.com";
  await saveShared({ accounts: withChromeAccount(initial, email) });
  const connected = (await readShared()).accounts;
  assert.deepEqual(connected, [{ ...primary, email, label: "me" }]);
  assert.equal(withChromeAccount(connected, email), connected);
  await saveShared({ accounts: withoutAccount(connected, "primary") });
  assert.deepEqual((await readShared()).accounts, []);
});

test("older settings and manually added accounts do not opt into Chrome", async () => {
  assert.deepEqual(legacyAccounts(new MemoryStorage({ settings: "{}" })), []);
  const manual = legacyAccounts(new MemoryStorage({ "account:work@nyu.edu": "work@nyu.edu" }));
  assert.deepEqual(manual.map((a) => a.id), ["work@nyu.edu"]);
  fakeLocalStorageArea({ "lg:accounts": [primary, ...manual] });
  assert.deepEqual((await readShared()).accounts, manual);
});

test("migration moves legacy state into chrome.storage.local once and clears the old keys", async () => {
  const local: Record<string, unknown> = {};
  fakeLocalStorageArea(local);
  const storage = legacy();
  await migrateLegacyStorage(storage);
  const shared = await readShared();
  assert.deepEqual(shared.accounts.map((a) => a.id), ["work@nyu.edu", "primary"]);
  assert.equal(shared.settings.theme, "dark");
  assert.equal(shared.settings.size, "medium");
  assert.deepEqual(Object.keys(storage).filter((k) => !["data"].includes(k)), ["unrelated"]);

  const connected = withChromeAccount([], "me@gmail.com");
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

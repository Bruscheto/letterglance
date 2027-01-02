import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { useGlance } from "../../src/gmail/useGlance.ts";
import { useInboxes } from "../../src/gmail/useInboxes.ts";
import { useSeenMail } from "../../src/gmail/useSeenMail.ts";
import { useRemoteList } from "../../src/gmail/useRemoteList.ts";
import { useMailActions } from "../../src/gmail/useMailActions.ts";
import { knownKey } from "../../src/shared/messageKey.ts";
import { checkStatus, writeInbox } from "../../src/shared/store.ts";
import type { InboxSnapshot } from "../../src/shared/store.ts";
import { ENGLISH } from "../../src/i18n/index.ts";
import type { Account, Message, NotifyMode } from "../../src/shared/types.ts";

const window = new Window();
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const session: Record<string, unknown> = {};
const account: Account = { id: "test@example.invalid", email: "test@example.invalid", label: "Test", color: "blue", badge: false, notify: false };
const message: Message = { id: "1", accountId: account.id, subject: "Test", receivedAt: 1, snippet: "", from: { name: "Test", email: account.email } };
const snapshot = { messages: [message], total: 2, email: account.email, updated: Date.now() };
type StorageListener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
const listeners = new Set<StorageListener>();
const storage = {
  get: async () => ({ ...session, ["grant:" + account.id]: { token: "test", expires: Date.now() + 3600000 } }),
  set: async (patch: object) => {
    Object.assign(session, patch);
    const changes = Object.fromEntries(Object.entries(patch).map(([key, newValue]) => [key, { newValue }]));
    for (const listener of listeners) listener(changes, "session");
  },
};
globalThis.chrome = {
  storage: {
    session: storage, local: storage,
    onChanged: { addListener: (l: StorageListener) => listeners.add(l), removeListener: (l: StorageListener) => listeners.delete(l) },
  },
  runtime: { sendMessage: async () => {}, onMessage: { addListener() {}, removeListener() {} } },
} as unknown as typeof chrome;

const failOnError = (error: unknown): void => assert.fail(String(error));

async function renderHook<T>(useValue: () => T) {
  const root = createRoot(document.createElement("div"));
  let current: T;
  function Host() {
    current = useValue();
    return null;
  }
  await act(async () => root.render(createElement(Host)));
  return { get value() { return current; }, close: () => act(() => root.unmount()) };
}

test("a delayed refresh cannot replace a newer page in React or session storage", async () => {
  const first = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  let lists = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes("labels/INBOX")) return Response.json({ messagesUnread: 2 });
    if (++lists === 1) {
      started.resolve();
      return first.promise;
    }
    return Response.json({ messages: [{ id: "1" }] });
  };
  const hook = await renderHook(() => useInboxes([account], true, { [account.id]: snapshot }));
  await act(async () => {
    const old = hook.value.load();
    await started.promise;
    await hook.value.loadMore([account.id]);
    first.resolve(Response.json({ messages: [] }));
    await old;
  });
  assert.equal(hook.value.inboxes[account.id]?.messages[0]?.id, "1");
  assert.deepEqual(session["lg:inbox:" + account.id], { version: 3, ...hook.value.inboxes[account.id] });
  assert.equal(hook.value.refreshing, false);
  await hook.close();
});

test("search keeps recent queries and evicts the least recently used answer", async () => {
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return Response.json({ messages: [] });
  };
  const hook = await renderHook(() => useRemoteList([account], [], failOnError, { freshMs: 60000 }));
  const search = (key: string) => act(async () => {
    hook.value.load(key, { params: "q=" + key, unreadParams: "q=unread", attachmentParams: "" });
    await new Promise((resolve) => setImmediate(resolve));
  });
  for (let i = 0; i < 12; i++) await search(String(i));
  assert.equal(requests, 24);
  await search("0");
  await search("12");
  await search("0");
  assert.equal(requests, 26);
  await search("1");
  assert.equal(requests, 28);
  await hook.close();
});

test("concurrent body reads share a request and removal invalidates late responses", async () => {
  const response = Promise.withResolvers<Response>();
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return response.promise;
  };
  const inboxes = { [account.id]: snapshot };
  const hook = await renderHook(() => useMailActions(inboxes, [], {}, ENGLISH));
  const row = { ...message, id: knownKey(account.id, message.id) };
  await act(async () => {
    const { loadBody, forgetAccount } = hook.value.actions;
    const first = loadBody(row);
    assert.equal(first, loadBody(row));
    await forgetAccount(account.id);
    response.resolve(Response.json({ payload: { mimeType: "text/plain", body: { data: "SGVsbG8" } } }));
    await first;
  });
  assert.equal(requests, 1);
  assert.deepEqual(hook.value.bodies, {});
  await hook.close();
});

test("a body that arrives after another popup page removed its account is not kept", async () => {
  const response = Promise.withResolvers<Response>();
  globalThis.fetch = async () => (await response.promise).clone();
  const other = { ...account, id: "other@example.invalid", email: "other@example.invalid" };
  const kept = { [knownKey(other.id, "1")]: { paragraphs: ["Kept"], attachments: [] } };
  const inboxes = { [account.id]: snapshot, [other.id]: { ...snapshot, email: other.email, messages: [{ ...message, accountId: other.id }] } };
  Object.assign(session, { "lg:accounts": [account, other], ["grant:" + other.id]: { token: "test", expires: Date.now() + 3600000 } });
  const hook = await renderHook(() => useMailActions(inboxes, [], kept, ENGLISH));
  await act(async () => {
    const late = hook.value.actions.loadBody({ ...message, id: knownKey(account.id, message.id) });
    Object.assign(session, { "lg:accounts": [other], "lg:bodies": { version: 3, bodies: kept } });
    response.resolve(Response.json({ payload: { mimeType: "text/plain", body: { data: "SGVsbG8" } } }));
    await late;
    await new Promise((resolve) => setImmediate(resolve));
  });
  assert.deepEqual(session["lg:bodies"], { version: 3, bodies: kept });
  // Mail of an account that is still connected is kept as before.
  await act(async () => {
    await hook.value.actions.loadBody({ ...message, id: knownKey(other.id, "2") });
    await new Promise((resolve) => setImmediate(resolve));
  });
  assert.deepEqual(Object.keys((session["lg:bodies"] as { bodies: object }).bodies), [knownKey(other.id, "1"), knownKey(other.id, "2")]);
  await hook.close();
  for (const key of ["lg:accounts", "lg:bodies", "grant:" + other.id]) delete session[key];
});

test("star and undo use the chosen account and send the bare ID to Gmail", async () => {
  const other = { ...message, accountId: "me@gmail.com" };
  const inboxes = { primary: { ...snapshot, messages: [other] }, [account.id]: snapshot };
  const calls: string[] = [];
  globalThis.fetch = async (url) => {
    calls.push(new URL(String(url)).pathname);
    return Response.json({});
  };
  const hook = await renderHook(() => useMailActions(inboxes, [], {}, ENGLISH));
  const key = knownKey(account.id, message.id);
  await act(async () => hook.value.actions.setStarred([key], true));
  assert.deepEqual(hook.value.stars, { [key]: true });
  await act(async () => hook.value.actions.undo());
  assert.deepEqual(hook.value.stars, {});
  assert.deepEqual(calls, Array(2).fill("/gmail/v1/users/me/messages/1/modify"));
  await hook.close();
});

test("when Gmail refuses part of a change, only that mail comes back and Retry sends only that", async () => {
  const calls: string[] = [];
  const refuse = new Set(["2", "3"]);
  globalThis.fetch = async (url) => {
    const id = new URL(String(url)).pathname.split("/").at(-2)!;
    calls.push(id);
    return refuse.has(id) ? new Response("{}", { status: 500 }) : Response.json({});
  };
  const keys = ["1", "2", "3"].map((id) => knownKey(account.id, id));
  const inboxes = { [account.id]: inboxOf([mail("1", 1), mail("2", 2), mail("3", 3)]) };
  const hook = await renderHook(() => useMailActions(inboxes, [], {}, ENGLISH));
  await act(async () => hook.value.actions.archive(keys));
  assert.deepEqual(Object.keys(hook.value.hidden), [keys[0]]);
  assert.equal(hook.value.toast!.label, "Archived");
  assert.match(hook.value.failure!.text, /2/);

  calls.length = 0;
  refuse.delete("2");
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  await act(async () => { hook.value.failure!.retry!(); await settle(); });
  assert.deepEqual(calls, ["2", "3"]);
  assert.deepEqual(Object.keys(hook.value.hidden), keys.slice(0, 2));
  refuse.clear();
  await act(async () => { hook.value.failure!.retry!(); await settle(); });
  assert.equal(hook.value.failure, null);
  assert.deepEqual(Object.keys(hook.value.hidden), keys);
  await hook.close();
});

test("a failed Undo says so and can be tried again", async () => {
  let refuse = false;
  globalThis.fetch = async () => (refuse ? new Response("{}", { status: 500 }) : Response.json({}));
  const inboxes = { [account.id]: snapshot };
  const hook = await renderHook(() => useMailActions(inboxes, [], {}, ENGLISH));
  const key = knownKey(account.id, message.id);
  await act(async () => hook.value.actions.markRead([key]));
  refuse = true;
  await act(async () => hook.value.actions.undo());
  assert.deepEqual(Object.keys(hook.value.hidden), [key], "Gmail still has it as read");
  refuse = false;
  await act(async () => { hook.value.failure!.retry!(); await new Promise((resolve) => setTimeout(resolve, 20)); });
  assert.deepEqual(hook.value.hidden, {});
  assert.equal(hook.value.failure, null);
  await hook.close();
});

test("a completed request no longer retains an evicted message body", async () => {
  const calls: string[] = [];
  globalThis.fetch = async (url) => {
    calls.push(new URL(String(url)).pathname);
    return Response.json({ payload: { mimeType: "text/plain", body: { data: "SGVsbG8" } } });
  };
  // A message opened from a previous search falls out of the retained list on the next save.
  const inboxes = {};
  const hook = await renderHook(() => useMailActions(inboxes, [], {}, ENGLISH));
  const read = (id: string) => act(async () => {
    await hook.value.actions.loadBody({ ...message, id: knownKey(account.id, id) });
  });
  await read("1");
  await read("1");
  await read("2");
  await read("1");
  assert.deepEqual(calls, ["1", "2", "1"].map((id) => "/gmail/v1/users/me/messages/" + id));
  await hook.close();
});

const mail = (id: string, receivedAt: number, patch: Partial<Message> = {}): Message => ({ ...message, id, receivedAt, ...patch });
const inboxOf = (messages: Message[], patch: Partial<InboxSnapshot> = {}): InboxSnapshot =>
  ({ email: account.email, total: messages.length, messages, updated: Date.now(), ...patch });
const noRequests = async (url: unknown): Promise<Response> => assert.fail("unexpected request to " + url);

test("an open popup shows mail the worker finds, and marks only new mail as new", async () => {
  globalThis.fetch = noRequests as typeof fetch;
  const start = inboxOf([mail("2", 2), mail("1", 1)]);
  const cleared = new Set<string>();
  const hook = await renderHook(() => useInboxes([account], true, { [account.id]: start }, (key) => cleared.has(key)));
  const fromWorker = (messages: Message[], patch: Partial<InboxSnapshot>) => act(() => writeInbox(account.id, inboxOf(messages, patch)));
  const shown = () => hook.value.inboxes[account.id]?.messages.map((m) => m.id);

  await fromWorker([mail("3", 3), mail("2", 2)], { updated: start.updated + 1 });
  assert.deepEqual(shown(), ["3", "2"], "mail read elsewhere leaves");
  assert.deepEqual(hook.value.freshIds, [knownKey(account.id, "3")]);

  await fromWorker([mail("9", 9)], { updated: start.updated });
  assert.deepEqual(shown(), ["3", "2"], "an older snapshot changes nothing");

  // Cleared here: it stays at hand for Undo, and coming back is not an arrival.
  cleared.add(knownKey(account.id, "3"));
  await fromWorker([mail("2", 2)], { updated: start.updated + 2 });
  assert.deepEqual(shown(), ["3", "2"]);
  assert.equal(hook.value.inboxes[account.id]?.total, 2, "the total includes it until the caller takes it off");
  cleared.clear();
  await fromWorker([mail("2", 2)], { updated: start.updated + 3 });
  await fromWorker([mail("3", 3), mail("2", 2)], { updated: start.updated + 4 });
  assert.deepEqual(hook.value.freshIds, [knownKey(account.id, "3")], "not new a second time");
  await hook.close();
  assert.equal(listeners.size, 0);
});

test("older mail the user scrolled to stays when the worker lists only the newest", async () => {
  globalThis.fetch = noRequests as typeof fetch;
  const start = inboxOf([mail("3", 3), mail("2", 2), mail("1", 1)]);
  const hook = await renderHook(() => useInboxes([account], true, { [account.id]: start }));
  await act(() => writeInbox(account.id, inboxOf([mail("4", 4), mail("3", 3)], { total: 4, updated: start.updated + 1 })));
  assert.deepEqual(hook.value.inboxes[account.id]?.messages.map((m) => m.id), ["4", "3", "2", "1"]);
  assert.equal(hook.value.inboxes[account.id]?.total, 4);
  await hook.close();
});

test("with Needs you, mail counts as seen only once its sender was looked up", async () => {
  const stranger = { name: "Dana", email: "dana@example.invalid" };
  const arrival = mail("2", 2, { from: stranger, to: [account.email], unread: true });
  const cache = { self: [account.email], sent: { [stranger.email]: false }, starred: { [stranger.email]: false }, lookedUp: ["1"], labels: {}, marked: {}, marksAt: Date.now() };
  const known = () => Object.keys((session["lg:known"] as Record<string, object>)[account.id] ?? {});
  const open = (notify: NotifyMode) => renderHook(() => {
    const { inboxes } = useInboxes([account], true, { [account.id]: inboxOf([arrival]) });
    const glance = useGlance([account], inboxes, { caches: { [account.id]: cache }, glanced: [] });
    useSeenMail(inboxes, glance.contexts, notify);
  });
  const settle = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  const prepare = () => Object.assign(session, { "lg:accounts": [account], ["lg:glance:" + account.id]: cache, "lg:known": { [account.id]: { 1: { automated: false } } } });

  prepare();
  const lookup = Promise.withResolvers<void>();
  globalThis.fetch = async () => {
    await lookup.promise;
    return Response.json({ messages: [{ id: "sent" }] });
  };
  const waiting = await open("needs");
  await settle();
  assert.deepEqual(known(), ["1"], "closed now, the worker still notifies");
  await act(async () => lookup.resolve());
  await settle();
  assert.deepEqual(known(), ["1", "2"]);
  await waiting.close();

  // A lookup that fails leaves it to the worker as well.
  prepare();
  globalThis.fetch = async () => new Response("{}", { status: 400 });
  const failed = await open("needs");
  await settle();
  assert.deepEqual(known(), ["1"]);
  await failed.close();

  // The other modes don't depend on the sender's history.
  prepare();
  const everything = await open("all");
  await settle();
  assert.deepEqual(known(), ["1", "2"]);
  await everything.close();

  // Before the worker's first check there is nothing to add to: that check decides what is new.
  prepare();
  session["lg:known"] = {};
  const first = await open("all");
  await settle();
  assert.deepEqual(session["lg:known"], {});
  await first.close();
});

test("the background check reports the account read longest ago, and names it only when others are ahead", () => {
  const work = { ...account, id: "work", label: "Work" };
  assert.deepEqual(checkStatus([account, work], { [account.id]: 5, work: 5 }), { at: 5, behind: null });
  assert.deepEqual(checkStatus([account, work], { [account.id]: 5, work: 2 }), { at: 2, behind: work });
  assert.deepEqual(checkStatus([account, work], { [account.id]: 5 }), { at: null, behind: work });
  assert.deepEqual(checkStatus([account], { [account.id]: 5, work: 2 }), { at: 5, behind: null }, "a removed account no longer counts");
  assert.deepEqual(checkStatus([account, work], {}), { at: null, behind: null });
  assert.deepEqual(checkStatus([], {}), { at: null, behind: null });
});

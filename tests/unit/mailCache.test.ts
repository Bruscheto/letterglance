import assert from "node:assert/strict";
import { test } from "node:test";
import { Window } from "happy-dom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { useInboxes } from "../../src/gmail/useInboxes.ts";
import { useRemoteList } from "../../src/gmail/useRemoteList.ts";
import { useMailActions } from "../../src/gmail/useMailActions.ts";
import { knownKey } from "../../src/shared/messageKey.ts";
import { ENGLISH } from "../../src/i18n/index.ts";
import type { Account, Message } from "../../src/shared/types.ts";

const window = new Window();
Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
const session: Record<string, unknown> = {};
const account: Account = { id: "test@example.invalid", email: "test@example.invalid", label: "Test", color: "blue", badge: false, notify: false };
const message: Message = { id: "1", accountId: account.id, subject: "Test", receivedAt: 1, snippet: "", from: { name: "Test", email: account.email } };
const snapshot = { messages: [message], total: 2, email: account.email, updated: Date.now() };
const storage = {
  get: async () => ({ ...session, ["grant:" + account.id]: { token: "test", expires: Date.now() + 3600000 } }),
  set: async (patch: object) => Object.assign(session, patch),
};
globalThis.chrome = {
  storage: { session: storage, local: storage },
  runtime: { sendMessage: async () => {}, onMessage: { addListener() {}, removeListener() {} } },
} as unknown as typeof chrome;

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
  const hook = await renderHook(() => useRemoteList([account], [], assert.fail, { freshMs: 60000 }));
  const search = (key: string) => act(async () => {
    hook.value.load(key, { params: "q=" + key, unreadParams: "q=unread" });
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
  const hook = await renderHook(() => useMailActions(inboxes, [], assert.fail, {}, ENGLISH));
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

test("star and undo use the chosen account and send the bare ID to Gmail", async () => {
  const other = { ...message, accountId: "me@gmail.com" };
  const inboxes = { primary: { ...snapshot, messages: [other] }, [account.id]: snapshot };
  const calls: string[] = [];
  globalThis.fetch = async (url) => {
    calls.push(new URL(String(url)).pathname);
    return Response.json({});
  };
  const hook = await renderHook(() => useMailActions(inboxes, [], assert.fail, {}, ENGLISH));
  const key = knownKey(account.id, message.id);
  await act(async () => hook.value.actions.setStarred([key], true));
  assert.deepEqual(hook.value.stars, { [key]: true });
  await act(async () => hook.value.actions.undo());
  assert.deepEqual(hook.value.stars, {});
  assert.deepEqual(calls, Array(2).fill("/gmail/v1/users/me/messages/1/modify"));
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
  const hook = await renderHook(() => useMailActions(inboxes, [], assert.fail, {}, ENGLISH));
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

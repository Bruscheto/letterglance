import assert from "node:assert/strict";
import { test } from "node:test";
import { build, reducer } from "../../src/mock/reducer.ts";
import { inQuietHours, matchesQuery } from "../../src/shared/model.ts";
import { snoozeTime } from "../../src/shared/time.ts";
import { ENGLISH } from "../../src/i18n/index.ts";
import type { Message } from "../../src/shared/types.ts";

globalThis.chrome = {
  runtime: { getURL: (path: string) => path },
  identity: { getRedirectURL: () => "" },
  // Every account is signed in.
  storage: { session: { get: async (key: string) => ({ [key]: { token: "t", expires: Date.now() + 3_600_000 } }) } },
} as unknown as typeof chrome;
const { STARRED_QUERY, knownKey, loadList, parseUnsubscribe, replyMime, replyTextFromMime } = await import("../../src/gmail/client.ts");
const { withSignature } = await import("../../src/shared/signature.ts");
const { parsePending } = await import("../../src/shared/outbox.ts");

const at = (iso: string) => new Date(iso);
const quiet = (from: number, to: number) => ({ quietHours: true, quietFrom: from, quietTo: to });

test("quiet hours wrap past midnight and stay off when disabled or empty", () => {
  assert.equal(inQuietHours(quiet(22, 7), at("2026-12-08T23:30:00")), true);
  assert.equal(inQuietHours(quiet(22, 7), at("2026-12-08T06:59:00")), true);
  assert.equal(inQuietHours(quiet(22, 7), at("2026-12-08T07:00:00")), false);
  assert.equal(inQuietHours(quiet(12, 14), at("2026-12-08T13:00:00")), true);
  assert.equal(inQuietHours(quiet(12, 14), at("2026-12-08T14:00:00")), false);
  assert.equal(inQuietHours({ ...quiet(22, 7), quietHours: false }, at("2026-12-08T23:30:00")), false);
  assert.equal(inQuietHours(quiet(9, 9), at("2026-12-08T09:30:00")), false);
});

test("search needs every word, in any field, case ignored", () => {
  const message = { from: { name: "Priya Natarajan", email: "priya@lumen.studio" }, subject: "Design review moved", snippet: "Thursday at 2" };
  assert.equal(matchesQuery(message, "priya thursday"), true);
  assert.equal(matchesQuery(message, "LUMEN review"), true);
  assert.equal(matchesQuery(message, "priya friday"), false);
});

test("unsubscribe prefers a web page, falls back to mail, and ignores unsafe links", () => {
  assert.equal(parseUnsubscribe("<mailto:off@list.example>, <https://list.example/u?x=1>"), "https://list.example/u?x=1");
  assert.equal(parseUnsubscribe("<mailto:off@list.example?subject=unsubscribe>"), "mailto:off@list.example?subject=unsubscribe");
  assert.equal(parseUnsubscribe("<javascript:alert(1)>"), undefined);
  assert.equal(parseUnsubscribe(""), undefined);
});

test("a reply is threaded, addressed to Reply-To, and encodes non-ASCII safely", () => {
  const original: Message = {
    id: "1", threadId: "t1", accountId: "me@gmail.com", receivedAt: 0, snippet: "",
    from: { name: "Zoë Brandt", email: "zoe@example.com" }, subject: "Café plans",
    rfcId: "<abc@mail>", references: "<root@mail>",
  };
  const mime = replyMime(original, "Sounds good —\nsee you", "me@example.com");
  const [head, body] = mime.split("\r\n\r\n");
  assert.match(head, /^From: me@example.com$/m);
  assert.match(head, /^To: =\?UTF-8\?B\?[\w+/=]+\?= <zoe@example.com>$/m);
  assert.match(head, /^Subject: =\?UTF-8\?B\?/m);
  assert.match(head, /^In-Reply-To: <abc@mail>$/m);
  assert.match(head, /^References: <root@mail> <abc@mail>$/m);
  assert.equal(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\r\n/g, "")), (c) => c.charCodeAt(0))), "Sounds good —\r\nsee you");

  const listReply = replyMime({ ...original, subject: "Re: Notes", replyTo: "Team <team@example.com>" }, "ok", "");
  assert.match(listReply, /^To: "Team" <team@example.com>$/m);
  assert.match(listReply, /^Subject: Re: Notes$/m);
  assert.doesNotMatch(listReply, /^From:/m);
});

test("snooze times far ahead show the date instead of a weekday", () => {
  const now = at("2026-12-08T10:00:00").getTime();
  assert.equal(snoozeTime(ENGLISH, at("2026-12-08T18:00:00").getTime(), now), "6:00 PM");
  assert.equal(snoozeTime(ENGLISH, at("2026-12-14T08:00:00").getTime(), now), "Mon 8:00 AM");
  assert.equal(snoozeTime(ENGLISH, at("2026-12-24T09:00:00").getTime(), now), "Dec 24, 9:00 AM");
});

test("starring sample mail can be undone, and a pending reply's undo changes no mail", () => {
  const start = build("inbox");
  const target = start.messages.find((m) => !m.starred)!;
  const starred = reducer(start, { type: "star", ids: [target.id], starred: true, label: "Starred" });
  assert.equal(starred.messages.find((m) => m.id === target.id)?.starred, true);
  const undone = reducer(starred, { type: "undo" });
  assert.equal(undone.messages.find((m) => m.id === target.id)?.starred, false);

  const pending = reducer(undone, { type: "reply-pending", key: 99, holdMs: 20_000 });
  assert.equal(pending.toast?.holdMs, 20_000, "a long window keeps its Undo toast up");
  assert.equal(pending.toast?.label, "Sending reply…");
  const cancelled = reducer(pending, { type: "undo" });
  assert.deepEqual(cancelled.messages, undone.messages);
  const sent = reducer(pending, { type: "reply-sent", key: 99 });
  assert.equal(sent.toast?.label, "Reply sent");
  assert.equal(sent.history.length, undone.history.length);
});

test("a list load fetches only unknown messages and reads unread state from the unread list", async () => {
  const requests: string[] = [];
  globalThis.fetch = (async (url: string) => {
    const path = new URL(url).pathname.split("/users/me/")[1];
    const search = new URL(url).searchParams;
    requests.push(path + (search.getAll("labelIds").includes("UNREAD") ? "?unread" : ""));
    if (path === "messages") {
      const ids = search.getAll("labelIds").includes("UNREAD") ? ["b"] : ["a", "b"];
      return { ok: true, text: async () => JSON.stringify({ messages: ids.map((id) => ({ id, threadId: id })) }) };
    }
    return { ok: true, text: async () => JSON.stringify({ threadId: "b", internalDate: "5", labelIds: ["STARRED", "UNREAD"], payload: { headers: [{ name: "From", value: "Bo <bo@x.com>" }] } }) };
  }) as typeof fetch;

  const cachedA: Message = { id: "a", accountId: "me@gmail.com", from: { name: "Al", email: "al@x.com" }, subject: "Hi", snippet: "", receivedAt: 9, unread: true, starred: true };
  const list = await loadList(STARRED_QUERY, "me@gmail.com", new Map([[knownKey("me@gmail.com", "a"), cachedA]]));
  assert.deepEqual(requests.sort(), ["messages", "messages/b", "messages?unread"]);
  assert.equal(list.find((m) => m.id === "a")?.unread, false);
  assert.equal(list.find((m) => m.id === "b")?.unread, true);

  const controller = new AbortController();
  let fetched = 0;
  globalThis.fetch = ((_url: string, init: RequestInit) => new Promise((_, reject) => {
    fetched += 1;
    const abort = () => reject(new DOMException("Aborted", "AbortError"));
    if (init.signal?.aborted) abort();
    init.signal?.addEventListener("abort", abort);
  })) as typeof fetch;
  const pending = loadList(STARRED_QUERY, "me@gmail.com", new Map(), 10, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(fetched, 0);
});

test("an undone reply's text reads back from its draft without the signature", () => {
  const original: Message = { id: "m1", accountId: "me@gmail.com", from: { name: "Dana", email: "dana@example.com" }, subject: "Plans", snippet: "", receivedAt: 0 };
  const text = "Thursday works —\nsee you there. Ünïcode ok.";
  assert.equal(replyTextFromMime(replyMime(original, text, "me@example.com")), text);
  const signature = "Alex\nLetterglance";
  const signatureChars = withSignature(text, signature).length - text.trimEnd().length;
  assert.equal(replyTextFromMime(replyMime(original, text, "me@example.com", signature), signatureChars), text);
  assert.throws(() => replyTextFromMime("no body here"));

  const pending = parsePending({ draftId: "d", accountId: "me@gmail.com", dueAt: 1, messageId: "m1", signatureChars: 12 });
  assert.deepEqual([pending?.messageId, pending?.signatureChars], ["m1", 12]);
  assert.equal(parsePending({ draftId: "d", accountId: "me@gmail.com", dueAt: 1, signatureChars: -4 })?.signatureChars, 0);
});

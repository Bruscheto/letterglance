import assert from "node:assert/strict";
import { test } from "node:test";
import { build, reducer } from "../../src/mock/reducer.ts";
import type { MockAction, MockState } from "../../src/mock/reducer.ts";

const run = (state: MockState, ...actions: MockAction[]) => actions.reduce(reducer, state);
const unread = (state: MockState) => state.messages.filter((m) => m.done === null).length;

test("each scenario starts where the prototype panel says", () => {
  assert.equal(build("first-run").status, "onboarding");
  assert.equal(build("sign-in-error").authError, "errors.authDenied");
  assert.equal(unread(build("caught-up")), 0);
  assert.equal(build("reconnect").accounts.find((a) => a.id === "shop")?.status, "reconnect");
  assert.equal(build("offline").offline, true);
});

test("clearing mail can be undone one step at a time", () => {
  const start = build("inbox");
  const [a, b] = start.messages;
  const cleared = run(start, { type: "done", ids: [a.id], kind: "read", label: "Marked as read" }, { type: "done", ids: [b.id], kind: "archived", label: "Archived" });
  assert.equal(unread(cleared), unread(start) - 2);
  const undone = run(cleared, { type: "undo" });
  assert.equal(undone.messages.find((m) => m.id === b.id)?.done, null);
  assert.equal(undone.messages.find((m) => m.id === a.id)?.done, "read");
});

test("undoing a delete brings mail back as it was, read or unread", () => {
  const start = build("inbox");
  const [a, b] = start.messages;
  const ids = [a.id, b.id];
  const deleted = run(start, { type: "done", ids: [a.id], kind: "read", label: "Marked as read" }, { type: "done", ids, kind: "trashed", label: "Moved to Trash" });
  assert.deepEqual(deleted.messages.filter((m) => ids.includes(m.id)).map((m) => m.done), ["trashed", "trashed"]);
  assert.deepEqual(run(deleted, { type: "undo" }).messages.filter((m) => ids.includes(m.id)).map((m) => m.done), ["read", null]);
});

test("new mail arrives in order, and a manual check with nothing new says so", () => {
  let state = build("inbox");
  const queued = state.arriving.length;
  for (let i = 0; i < queued; i++) state = reducer(state, { type: "receive" });
  assert.equal(state.freshIds.length, queued);
  state = reducer(state, { type: "refresh-done" });
  assert.equal(state.toast?.label, "No new mail");
});

test("connecting adds the chosen account and confirms it", () => {
  const state = run(build("first-run"), { type: "connecting" }, { type: "connected" });
  assert.equal(state.status, "ready");
  assert.deepEqual(state.accounts.map((a) => a.id), ["personal"]);
  assert.equal(state.toast?.label, "Connected alex.rivera@gmail.com");
});

test("account edits use the same rules as the extension", () => {
  const state = run(build("inbox"), { type: "move-account", id: "shop", delta: -2 }, { type: "update-account", id: "shop", patch: { label: "Bakery", id: "x" } });
  assert.deepEqual(state.accounts.map((a) => [a.id, a.label]), [["shop", "Bakery"], ["work", "Work"], ["personal", "Personal"]]);
});

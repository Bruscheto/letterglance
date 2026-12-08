import assert from "node:assert/strict";
import { test } from "node:test";
import { BUSY_PAUSE_MS, EMPTY_MEMORY, isPaused, parseMemory, pickToExplain, withAnswer, withFailure } from "../../src/ai/explain.ts";
import { MAX_ASKS } from "../../src/ai/prompts.ts";

const SETUP = "anthropic:claude-haiku-5-5:1";
const NOW = 1_000_000;
const keyOf = (id: string) => "anthropic:claude-haiku-5-5:" + id;
const mail = (n: number) => Array.from({ length: n }, (_, i) => ({ id: "m" + i, receivedAt: i }));
const pick = (memory = EMPTY_MEMORY, inFlight = new Set<string>(), now = NOW, setup = SETUP) =>
  pickToExplain(mail(3), keyOf, memory, inFlight, setup, now).map((m) => m.id);

test("only the newest few are sent", () => {
  assert.deepEqual(pickToExplain(mail(8), keyOf, EMPTY_MEMORY, new Set(), SETUP, NOW).map((m) => m.id), ["m7", "m6", "m5", "m4", "m3"]);
  assert.equal(MAX_ASKS, 5);
});

test("messages with a line, already tried, or in flight are not sent again", () => {
  const memory = withAnswer(EMPTY_MEMORY, [keyOf("m2"), keyOf("m1")], ["Asks if Saturday works", null]);
  assert.deepEqual(memory.lines, { [keyOf("m2")]: "Asks if Saturday works" });
  assert.deepEqual(memory.tried, [keyOf("m1")]);
  assert.deepEqual(pick(memory), ["m0"]);
  assert.deepEqual(pick(EMPTY_MEMORY, new Set([keyOf("m0"), keyOf("m1"), keyOf("m2")])), []);
});

test("a rejected key pauses until the setup changes", () => {
  const memory = withFailure(EMPTY_MEMORY, [keyOf("m2")], "auth", SETUP, NOW);
  assert.deepEqual(pick(memory, new Set(), NOW + 86_400_000), [], "still paused a day later");
  assert.deepEqual(pick(memory, new Set(), NOW, "anthropic:claude-haiku-5-5:2"), ["m2", "m1", "m0"], "a new key lifts it");
  assert.equal(isPaused(withFailure(EMPTY_MEMORY, [], "model", SETUP, NOW), SETUP, NOW), true);
});

test("a busy provider pauses for a while, then sending resumes", () => {
  const memory = withFailure(EMPTY_MEMORY, [keyOf("m2")], "busy", SETUP, NOW);
  assert.deepEqual(pick(memory, new Set(), NOW + BUSY_PAUSE_MS - 1), []);
  assert.deepEqual(pick(memory, new Set(), NOW + BUSY_PAUSE_MS), ["m2", "m1", "m0"]);
});

test("unusable answers mark the messages tried; offline tries again next time", () => {
  const refused = withFailure(EMPTY_MEMORY, [keyOf("m2"), keyOf("m1")], "refused", SETUP, NOW);
  assert.deepEqual(pick(refused), ["m0"]);
  assert.equal(withFailure(EMPTY_MEMORY, [keyOf("m2")], "offline", SETUP, NOW), EMPTY_MEMORY);
});

test("stored memory is read defensively", () => {
  assert.deepEqual(parseMemory(null), EMPTY_MEMORY);
  assert.deepEqual(parseMemory({ "anthropic:x:m1": "old shape" }), EMPTY_MEMORY);
  const stored = { lines: { a: "Line", b: 3 }, tried: ["c", 4], pause: { kind: "busy", setup: SETUP, until: 5 } };
  assert.deepEqual(parseMemory(stored), { lines: { a: "Line" }, tried: ["c"], pause: { kind: "busy", setup: SETUP, until: 5 } });
  assert.equal(parseMemory({ pause: { kind: "forever" } }).pause, null);
});

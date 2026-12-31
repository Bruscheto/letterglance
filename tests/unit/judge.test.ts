import assert from "node:assert/strict";
import { test } from "node:test";
import { BUSY_PAUSE_MS, EMPTY_MEMORY, JUDGE_BATCH, inBatches, isPaused, parseMemory, pickToJudge, withAnswer, withFailure } from "../../src/ai/judge.ts";
import { MAX_JUDGED } from "../../src/ai/prompts.ts";
import type { Judgement } from "../../src/shared/glance.ts";

const SETUP = "anthropic:claude-haiku-5-5:1";
const NOW = 1_000_000;
const keyOf = (id: string) => "anthropic:claude-haiku-5-5:" + id;
const mail = (n: number) => Array.from({ length: n }, (_, i) => ({ id: "m" + i, receivedAt: i }));
const idsOf = (messages: { id: string }[]) => new Set(messages.map((m) => m.id));
const pick = (memory = EMPTY_MEMORY, inFlight = new Set<string>(), now = NOW, setup = SETUP) =>
  pickToJudge(mail(3), idsOf(mail(3)), keyOf, memory, inFlight, setup, now).map((m) => m.id);

const yes: Judgement = { kind: "person", ask: "Asks if Saturday works" };

test("only the newest 50 are ever sent, 25 per request", () => {
  const all = idsOf(mail(80));
  const picked = pickToJudge(mail(80), all, keyOf, EMPTY_MEMORY, new Set(), SETUP, NOW).map((m) => m.id);
  assert.equal(MAX_JUDGED, 50);
  assert.deepEqual([picked.length, picked[0], picked.at(-1)], [50, "m79", "m30"]);
  const judged = withAnswer(EMPTY_MEMORY, picked.map(keyOf), picked.map(() => yes));
  assert.deepEqual(pickToJudge(mail(80), all, keyOf, judged, new Set(), SETUP, NOW), [], "older mail doesn't follow on the next opening");
  assert.deepEqual(inBatches(picked).map((batch) => batch.length), [25, 25]);
  assert.deepEqual(inBatches(picked.slice(0, JUDGE_BATCH + 1)).flat(), picked.slice(0, JUDGE_BATCH + 1));
  assert.deepEqual(inBatches([]), []);
});

test("one account's list doesn't get its own 50", () => {
  const send = (listed: string[]) => pickToJudge(mail(80), new Set(listed), keyOf, EMPTY_MEMORY, new Set(), SETUP, NOW).map((m) => m.id);
  assert.deepEqual(send(["m79", "m30", "m29", "m0"]), ["m79", "m30"], "older than the newest 50 of all mail stays here");
  assert.deepEqual(send(["m29", "m0"]), []);
});

test("messages already judged, tried, or in flight are not sent again", () => {
  const memory = withAnswer(EMPTY_MEMORY, [keyOf("m2"), keyOf("m1")], [yes, null]);
  assert.deepEqual(memory.judged, { [keyOf("m2")]: yes });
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
  const judged = { a: yes, b: 3, c: { kind: "urgent" }, d: { needs: true, reason: "asked" }, e: { kind: "other", ask: 4 } };
  const stored = { judged, tried: ["c", 4], pause: { kind: "busy", setup: SETUP, until: 5 } };
  assert.deepEqual(parseMemory(stored), { judged: { a: yes, e: { kind: "other" } }, tried: ["c"], pause: { kind: "busy", setup: SETUP, until: 5 } });
  assert.equal(parseMemory({ pause: { kind: "forever" } }).pause, null);
});

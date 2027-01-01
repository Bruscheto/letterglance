import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGLISH } from "../../src/i18n/index.ts";
import { groupOf, shortTime, snoozeTime } from "../../src/shared/time.ts";

// This test file runs in its own Node process, including on UTC CI runners.
process.env.TZ = "America/New_York";

test("a 23-hour Sunday does not pull Saturday mail into Yesterday or Monday snoozes into Today", () => {
  const saturday = Date.parse("2026-03-07T23:30:00");
  const sunday = Date.parse("2026-03-08T12:00:00");
  const monday = Date.parse("2026-03-09T00:30:00");
  assert.equal(groupOf(saturday, monday), "earlier");
  assert.equal(shortTime(ENGLISH, saturday, monday), "Sat");
  assert.equal(snoozeTime(ENGLISH, monday, sunday), "Mon 12:30 AM");
});

test("both ends of a 25-hour Sunday belong to the same local day", () => {
  const morning = Date.parse("2026-11-01T00:30:00");
  const night = Date.parse("2026-11-01T23:30:00");
  const monday = Date.parse("2026-11-02T09:00:00");
  assert.equal(groupOf(morning, monday), "yesterday");
  assert.equal(shortTime(ENGLISH, morning, monday), "12:30 AM");
  assert.equal(snoozeTime(ENGLISH, night, morning), "11:30 PM");
});

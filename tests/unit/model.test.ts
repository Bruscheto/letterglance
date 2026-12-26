import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SETTINGS, MAX_INSTRUCTIONS_CHARS, SIZES, cleanInstructions, compactCount, defaultLabel, fullCount, gmailUrl, sizeStyle, snoozeOptions,
  stepSize, withSettingsDefaults,
} from "../../src/shared/model.ts";
import { badgeCount, badgeText } from "../../src/shared/badge.ts";
import { groupLabel, groupOf, shortTime } from "../../src/shared/time.ts";
import { ENGLISH } from "../../src/i18n/index.ts";

const at = (iso: string) => new Date(iso);
const summary = (now: Date) => snoozeOptions(ENGLISH, now).map((o) => [o.label, new Date(o.until).toString().slice(0, 21)]);

test("snooze times on a Monday morning", () => {
  assert.deepEqual(summary(at("2026-12-07T09:30:00")), [
    ["Later today", "Mon Dec 07 2026 18:00"],
    ["Tomorrow", "Tue Dec 08 2026 08:00"],
    ["This weekend", "Sat Dec 12 2026 09:00"],
    ["Next week", "Mon Dec 14 2026 08:00"],
  ]);
});

test("late in the day 'Later today' becomes 'In 3 hours'; on weekends it is next weekend", () => {
  const evening = snoozeOptions(ENGLISH, at("2026-12-11T17:30:00"))[0];
  assert.equal(evening.label, "In 3 hours");
  assert.equal(evening.until - at("2026-12-11T17:30:00").getTime(), 3 * 3_600_000);
  const saturday = snoozeOptions(ENGLISH, at("2026-12-12T10:00:00"))[2];
  assert.deepEqual([saturday.label, new Date(saturday.until).getDate()], ["Next weekend", 19]);
});

test("every popup size fits Chrome's 600px popup limit, and stepping stops at the ends", () => {
  for (const size of SIZES) {
    const { zoom, height = 0 } = sizeStyle(size.id);
    assert.ok(height * zoom <= 600, `${size.id} is ${height * zoom}px tall`);
    const { maxHeight = 0 } = sizeStyle(size.id, true);
    assert.ok(maxHeight > 0 && maxHeight * zoom <= 600, `${size.id} sign-in can grow to ${maxHeight * zoom}px`);
  }
  assert.equal(stepSize("small", -1), "small");
  assert.equal(stepSize("xlarge", 1), "xlarge");
  assert.equal(stepSize("medium", 1), "large");
});

test("account names and Gmail links", () => {
  assert.equal(defaultLabel("alex.rivera@gmail.com"), "alex.rivera");
  assert.equal(defaultLabel("zq@nyu.edu"), "Nyu");
  assert.equal(defaultLabel(""), "Chrome account");
  assert.equal(gmailUrl({ email: "a@b.com" }, { threadId: "t1" }), "https://mail.google.com/mail/u/?authuser=a%40b.com#inbox/t1");
  assert.equal(gmailUrl(null, null), "https://mail.google.com/mail/u/#inbox");
});

test("badge counts respect the mode and per-account opt-out", () => {
  const rows = [
    { account: { badge: true }, unread: 12, people: 3, needs: 2 },
    { account: { badge: false }, unread: 5, people: 5, needs: 5 },
  ];
  assert.equal(badgeCount({ badge: "all" }, rows), 12);
  assert.equal(badgeCount({ badge: "people" }, rows), 3);
  assert.equal(badgeCount({ badge: "needs" }, rows), 2);
  assert.equal(badgeCount({ badge: "off" }, rows), 0);
  assert.equal(badgeText(0), "");
  assert.equal(badgeText(140), "99+");
});

test("rows from today and yesterday show the time; older ones show the day", () => {
  const now = at("2026-12-07T09:00:00").getTime();
  assert.equal(groupLabel(ENGLISH, groupOf(at("2026-12-06T23:00:00").getTime(), now)), "Yesterday");
  assert.equal(shortTime(ENGLISH, at("2026-12-06T23:00:00").getTime(), now), "11:00 PM");
  assert.equal(shortTime(ENGLISH, at("2026-12-03T10:00:00").getTime(), now), "Thu");
  assert.equal(shortTime(ENGLISH, at("2026-11-20T10:00:00").getTime(), now), "Nov 20");
});

test("large unread counts stay short in tabs and exact in the header, never rounded up", () => {
  assert.deepEqual([0, 42, 999, 1000, 2787, 6563, 9999, 12_480, 999_999, 1_250_000].map((n) => compactCount(ENGLISH, n)),
    ["0", "42", "999", "1k", "2.7k", "6.5k", "9.9k", "12k", "999k", "1.2M"]);
  assert.equal(fullCount(ENGLISH, 6563), "6,563");
});

test("stored settings fall back to defaults for values this version does not know", () => {
  assert.deepEqual(withSettingsDefaults(undefined), DEFAULT_SETTINGS);
  assert.equal(DEFAULT_SETTINGS.sendDelay, 5);
  assert.equal(DEFAULT_SETTINGS.notify, "needs");
  const odd = withSettingsDefaults({ sendDelay: 7, summaryLanguage: "xx", summaryDetail: "long", assistInstructions: 42, theme: "dark", notify: "loud" });
  assert.equal(odd.sendDelay, 5);
  assert.equal(odd.notify, "needs");
  assert.equal(withSettingsDefaults({ notify: "people" }).notify, "people", "a saved choice is kept");
  assert.equal(odd.summaryLanguage, "email");
  assert.equal(odd.summaryDetail, "brief");
  assert.equal(odd.assistInstructions, "");
  assert.equal(odd.theme, "dark", "known settings are kept");
  const chosen = withSettingsDefaults({ sendDelay: 0, summaryLanguage: "zh-Hant", summaryDetail: "detailed" });
  assert.deepEqual([chosen.sendDelay, chosen.summaryLanguage, chosen.summaryDetail], [0, "zh-Hant", "detailed"]);
});

test("instructions are trimmed, keep line breaks, lose control characters and stop at the limit", () => {
  assert.equal(cleanInstructions("  Lead with amounts.\r\nBe brief.\u0007  "), "Lead with amounts.\nBe brief.");
  assert.equal(cleanInstructions("x".repeat(600)).length, MAX_INSTRUCTIONS_CHARS);
  assert.equal(withSettingsDefaults({ assistInstructions: "y".repeat(600) }).assistInstructions.length, MAX_INSTRUCTIONS_CHARS);
});

import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { en } from "../../src/i18n/en.ts";
import { zhHans } from "../../src/i18n/zh-Hans.ts";
import { ENGLISH, createI18n, pseudoText, resolveLang } from "../../src/i18n/index.ts";
import type { Entry, MessageKey } from "../../src/i18n/index.ts";
import { compactCount, fullCount, snoozeOptions, withSettingsDefaults } from "../../src/shared/model.ts";
import { fullTime, relativeTime, shortTime, snoozeTime } from "../../src/shared/time.ts";
import { othersText, verdictText } from "../../src/shared/glance.ts";

const ROOT = new URL("../../", import.meta.url);
const SHIPPED = { "zh-Hans": zhHans };
const at = (iso: string) => new Date(iso).getTime();
const forms = (entry: Entry): string[] => (typeof entry === "string" ? [entry] : Object.values(entry));
const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const other = (entry: Entry): string => (typeof entry === "string" ? entry : entry.other);

test("every shipped dictionary has exactly the English keys, the same placeholders and an `other` plural", () => {
  for (const [lang, dictionary] of Object.entries(SHIPPED)) {
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(en).sort(), `${lang} keys`);
    for (const key of Object.keys(en) as MessageKey[]) {
      const source = en[key];
      const translated = dictionary[key];
      assert.equal(typeof translated, typeof source, `${lang} ${key} is ${typeof source === "string" ? "a string" : "plural"}`);
      if (typeof translated !== "string") assert.ok(translated.other, `${lang} ${key} needs an "other" form`);
      for (const form of forms(translated)) {
        assert.deepEqual(placeholders(form), placeholders(other(source)), `${lang} ${key} placeholders`);
      }
    }
  }
});

test("Follow browser: zh, zh-CN, zh-SG and zh-Hans are Simplified Chinese; everything else is English", () => {
  for (const browser of ["zh", "zh-CN", "zh-SG", "zh-Hans", "zh-Hans-CN"]) assert.equal(resolveLang("browser", browser), "zh-Hans", browser);
  for (const browser of ["en-US", "en-GB", "de", "ja", "zh-TW", "zh-HK", "zh-Hant-TW", "fr-CA"]) assert.equal(resolveLang("browser", browser), "en", browser);
  assert.equal(resolveLang("en", "zh-CN"), "en");
  assert.equal(resolveLang("zh-Hans", "en-US"), "zh-Hans");
});

test("an unknown stored language follows the browser", () => {
  assert.equal(withSettingsDefaults({ interfaceLanguage: "xx" }).interfaceLanguage, "browser");
  assert.equal(withSettingsDefaults({}).interfaceLanguage, "browser");
  assert.equal(withSettingsDefaults({ interfaceLanguage: "zh-Hans" }).interfaceLanguage, "zh-Hans");
});

test("plurals follow each language's rules; a missing key falls back to the key", () => {
  const zh = createI18n("zh-Hans", "en-US");
  assert.equal(ENGLISH.t("glance.needsYou", { count: 1 }), "1 needs you.");
  assert.equal(ENGLISH.t("glance.needsYou", { count: 2 }), "2 need you.");
  assert.equal(zh.t("glance.needsYou", { count: 1 }), "1 封需要你处理。");
  assert.equal(zh.t("status.archived", { count: 3 }), "3 封邮件已归档");
  assert.equal(ENGLISH.t("nope" as MessageKey), "nope");
});

test("English reads exactly as before", () => {
  const now = at("2026-12-08T10:00:00");
  assert.equal(verdictText(ENGLISH, 0, true), "Nothing needs you.");
  assert.equal(othersText(ENGLISH, 28, true), "28 others can wait");
  assert.equal(fullTime(ENGLISH, at("2026-12-24T09:00:00")), "Thu, Dec 24 at 9:00 AM");
  assert.equal(relativeTime(ENGLISH, now - 20_000, now), "just now");
  assert.equal(relativeTime(ENGLISH, now - 5 * 60_000, now), "5 min ago");
  assert.equal(relativeTime(ENGLISH, now - 2 * 3_600_000, now), "2 hr ago");
  assert.equal(snoozeTime(ENGLISH, at("2026-12-12T09:00:00"), now), "Sat 9:00 AM");
  assert.equal(compactCount(ENGLISH, 6563), "6.5k");
  assert.equal(ENGLISH.t("status.markedRead", { count: 1 }), "Marked as read");
  assert.equal(ENGLISH.t("status.markedRead", { count: 3 }), "3 messages marked as read");
  assert.equal(snoozeOptions(ENGLISH, new Date("2026-12-11T17:30:00"))[0].label, "In 3 hours");
});

test("Chinese formats dates and counts its own way", () => {
  const zh = createI18n("zh-Hans", "zh-CN");
  const now = at("2026-12-08T10:00:00");
  assert.match(snoozeTime(zh, at("2026-12-12T09:00:00"), now), /^周六\s?0?9:00$/);
  assert.match(snoozeTime(zh, at("2026-12-24T09:00:00"), now), /^12月24日\s?0?9:00$/);
  assert.equal(relativeTime(zh, now - 5 * 60_000, now), "5 分钟前");
  assert.equal(compactCount(zh, 6563), "6563");
  assert.equal(compactCount(zh, 12_999), "1.2万");
  assert.equal(fullCount(zh, 6563), "6,563");
});

test("dates follow the browser's own region when it is in the interface language", () => {
  const british = createI18n("browser", "en-GB");
  assert.equal(british.locale, "en-GB");
  assert.equal(shortTime(british, at("2026-11-20T10:00:00"), at("2026-12-08T10:00:00")), "20 Nov");
  assert.equal(createI18n("en", "zh-CN").locale, "en-US");
});

test("the pseudo-language marks and lengthens text and keeps placeholders", () => {
  const text = pseudoText("Snoozed until {time}");
  assert.ok(text.startsWith("⟦") && text.endsWith("⟧"));
  assert.ok(text.includes("{time}"));
  assert.ok(text.length >= "Snoozed until {time}".length * 1.4);
});

// Places that never wrap. Width counts a CJK character as 2 and anything else as 1, measured from what fits at
// the popup's 400px layout width, which is the same at every size (sizes zoom the whole layout).
const BUDGETS: Partial<Record<MessageKey, number>> = {
  "list.inbox": 10, "list.people": 10, "list.starred": 10, "tabs.all": 8,
  "settings.needsYou": 12, "settings.allUnread": 12, "settings.fromPeople": 12, "settings.allMail": 12, "settings.off": 12,
  "size.small": 12, "size.medium": 12, "size.large": 12, "size.xlarge": 12,
  "settings.themeSystem": 16, "settings.themeLight": 16, "settings.themeDark": 16,
  "advanced.brief": 24, "advanced.detailed": 24,
  "action.undo": 10, "status.openGmail": 12, "header.ask": 8, "header.asking": 10,
  "peek.next": 14, "action.markRead": 14, "peek.summarize": 12, "peek.continueReply": 16, "shortcuts.reply": 12,
  "composer.send": 8, "common.cancel": 10, "composer.suggest": 18, "composer.suggesting": 18,
  "assist.turnOn": 12, "assist.whatsSent": 16, "assist.agree": 20, "assist.checking": 20,
};
const displayWidth = (text: string): number => [...text].reduce((sum, c) => sum + (/[⺀-鿿＀-￯]/.test(c) ? 2 : 1), 0);

test("text in places that never wrap stays within its budget in every language", () => {
  for (const [lang, dictionary] of Object.entries({ en, ...SHIPPED })) {
    for (const [key, budget] of Object.entries(BUDGETS) as [MessageKey, number][]) {
      for (const form of forms(dictionary[key])) {
        assert.ok(displayWidth(form.replace(/\{\w+\}/g, "")) <= budget, `${lang} ${key} "${form}" is over ${budget}`);
      }
    }
  }
});

test("every manifest message exists in every _locales folder", async () => {
  const manifest = await readFile(new URL("public/manifest.json", ROOT), "utf8");
  const wanted = [...manifest.matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]);
  assert.ok(wanted.length >= 3);
  assert.equal(JSON.parse(manifest).default_locale, "en");
  for (const locale of await readdir(new URL("public/_locales/", ROOT))) {
    const messages = JSON.parse(await readFile(new URL(`public/_locales/${locale}/messages.json`, ROOT), "utf8")) as Record<string, unknown>;
    for (const name of wanted) assert.ok(messages[name], `${locale} is missing ${name}`);
  }
});

// Names, file names and brands that stay as they are in every language.
const ALLOWED = new Set(["Letterglance", "oauth.local.json", "Atkinson Hyperlegible Next", "Phosphor", "OpenAI", "Claude", "Yaru", "Ocean", "Oxygen"]);
const JSX_TEXT = /[^=]>\s*([^<>{}=]*[A-Za-z]{2,}[^<>{}=]*?)\s*</g;
const TEXT_PROP = /\b(?:label|title|placeholder|aria-label|detail|alt)(?:=|: )"([^"]*[A-Za-z]{2,}[^"]*)"/g;

test("interface text in components comes from the dictionary", async () => {
  const dir = new URL("src/popup/", ROOT);
  const files = [...(await readdir(dir)).filter((f) => f.endsWith(".tsx")).map((f) => new URL(f, dir)), new URL("src/ErrorBoundary.tsx", ROOT)];
  const found: string[] = [];
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split("\n");
    lines.forEach((line, index) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      for (const pattern of [JSX_TEXT, TEXT_PROP]) {
        for (const match of line.matchAll(pattern)) {
          if (!ALLOWED.has(match[1].trim())) found.push(`${file.pathname.split("/src/")[1]}:${index + 1} "${match[1].trim()}"`);
        }
      }
    });
  }
  assert.deepEqual(found, []);
});

test("About your data describes the user's own setup, in every language", async () => {
  const { aboutSections } = await import("../../src/popup/about.ts");
  for (const i18n of [ENGLISH, createI18n("zh-Hans", "en-US")]) {
    const text = (state: Parameters<typeof aboutSections>[1]) => aboutSections(i18n.t, state).flatMap((s) => s.lines).join(" ");
    const off = text({ provider: null, judgeOn: false });
    assert.ok(!off.includes("OpenAI") && !off.includes("Claude"), `${i18n.lang}: no provider without Assist`);
    const openai = text({ provider: "openai", judgeOn: true });
    assert.ok(openai.includes("OpenAI") && openai.includes("50"), `${i18n.lang}: names OpenAI and the 50-message limit`);
    assert.ok(text({ provider: "anthropic", judgeOn: false }).includes("Claude"), `${i18n.lang}: names Claude`);
  }
});

## Context

Interface text is written inline in about 40 files: JSX text and `label` / `title` / `placeholder` / `aria-label` props in `src/popup/`, `textContent` and static HTML in `src/pages/`, `signin.html` and `add-account.html`, status lines in `src/gmail/` and `src/mock/`, errors in `src/ai/`, labels in `src/shared/model.ts` (sizes, snooze choices, summary languages) and `src/shared/glance.ts` (the verdict), and notifications in `src/extension/checker.ts`. A rough scan finds 300 to 400 strings. `public/boot.js` has none: it only restores the size, the color and the last inbox markup.

Formatting is pinned to English: `time.ts` and `model.ts` pass `"en-US"` to `toLocale*String`, `Settings.tsx` formats quiet hours with `"en-US"`, and plurals are `count === 1 ?` branches or helpers that glue words together (`` `${count} messages ${done.toLowerCase()}` ``).

Some strings are also identifiers: `REPLY_CANCELLED` is compared with `error.message`, and `checker.ts` matches `RECONNECT_MESSAGE` and `startsWith("Chrome sign-in")`. Translating those as they are would break the logic.

The popup is 400 CSS px wide at every size; a size is a `zoom` (1, 1.1, 1.2, 1.35) with the layout height `min(580, floor(596 / zoom))`, so 580, 541, 496 and 441 px. Width available to text is the same at every size; height is tightest at Extra large.

`main.tsx` already loads the popup code and its saved state in parallel before the first render, so anything the first frame needs can load there too. Text fields have no IME handling: no handler checks `isComposing`.

## Goals / Non-Goals

**Goals**
- A person can use Letterglance in Simplified Chinese, chosen in Settings or taken from Chrome.
- Switching language takes effect at once in the popup and for the next notification, with no reload.
- English output stays exactly as it is today, character for character.
- Adding Spanish, French or Japanese later means adding one dictionary file, a `_locales` folder and a review, with no code changes.
- No view outgrows the popup or wraps a no-wrap label at any size in any shipped language.

**Non-Goals**
- Languages other than English and Simplified Chinese in this change.
- Right-to-left languages. Mirroring the layout is its own piece of work.
- Translating mail, sender names, account names the user typed, Assist prompts or Assist output.
- Translating `privacy.html` (stays English for now).
- Per-account languages, or different keyboard shortcuts per language. Shortcut keys are the same everywhere.
- A bundled CJK web font.

## Decisions

### The setting and how it resolves

```ts
type InterfaceLanguage = "browser" | "en" | "zh-Hans";   // stored; default "browser"
type Lang = "en" | "zh-Hans";                             // resolved
```

`interfaceLanguage` joins `Settings` in `chrome.storage.local`, validated on read like the other fields (unknown values fall back to `"browser"`). It is a preference, not mail content.

"Follow browser" reads `chrome.i18n.getUILanguage()` in the popup, pages and worker (`navigator.language` in the web prototype) and maps it:

| Browser language | Interface |
| --- | --- |
| `zh`, `zh-CN`, `zh-SG`, `zh-Hans-*` | Simplified Chinese |
| anything else, including `zh-TW`, `zh-HK` | English |

Dates and numbers use the browser's own locale when its language matches the interface language (an `en-GB` Chrome keeps "8 Dec"), otherwise the interface language's default (`en-US`, `zh-CN`).

The select sits in its own top-level Settings group, "Language", with a monochrome globe icon, just before Appearance. Options are "Follow browser (English)" or "Follow browser (简体中文)", naming what the browser currently resolves to, then "English" and "简体中文". Language names are always written in their own language, never translated, so the way back is readable from any language. "Follow browser" itself is translated.

### One dictionary, typed

```ts
// src/i18n/en.ts — the source of truth
export const en = {
  "settings.title": "Settings",
  "glance.needsYou": { one: "{count} needs you.", other: "{count} need you." },
  "notify.newMessages": { one: "1 new message", other: "{count} new messages" },
  "notify.inAccount": "In {account}",
  // …
} as const;
export type MessageKey = keyof typeof en;
export type Dictionary = Record<MessageKey, string | Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>;

// src/i18n/zh-Hans.ts
export const zhHans: Dictionary = { "settings.title": "设置", "glance.needsYou": { other: "{count} 封需要你处理。" }, … };
```

- Flat dotted keys grouped by area (`inbox.*`, `peek.*`, `settings.*`, `notify.*`, `signin.*`, `errors.*`).
- `t(key, params?)` picks a plural form with `Intl.PluralRules(locale).select(params.count)` when the entry is an object (falling back to `other`), then fills `{name}` placeholders; numbers are formatted with `Intl.NumberFormat`. A key missing at runtime falls back to English, then to the key itself, and logs once in development.
- `tRich(key, parts)` fills placeholders with React nodes, for the few sentences that hold a link (the font credit) so the sentence is never split.
- Typing `zhHans` as `Dictionary` makes TypeScript fail on a missing or extra key. A unit test checks that each translation has the same placeholders as its English entry and an `other` form where English has plural forms.
- React reads it through `I18nProvider` (resolved language, `t`, formatters) and `useT()`. Code outside React gets `t` passed in or returns a code the caller translates: `useMailActions` status lines, `glance.ts` verdicts, `model.ts` size and snooze labels become ids with labels looked up at render.
- Both dictionaries are imported statically: Chinese adds about 15 KB to the popup and worker bundles, and the first frame never shows English before switching. When a third language arrives, dictionaries move to one chunk per language, loaded in `main.tsx` alongside `readPopupStart()` so the first frame still has the right text.

**Alternative considered:** i18next or FormatJS. Both solve plurals and interpolation, which `Intl` already does here, and add 20 to 40 KB and an ICU message syntax to learn. A 60-line `t()` over `Intl` covers what this popup needs.

**Alternative considered:** `chrome.i18n.getMessage` with `_locales` for everything. It follows only Chrome's language, so a manual choice is impossible, and it is unavailable in the web prototype.

### What is translated

Translated: all visible text, `aria-label`, `title`, `placeholder` and `alt`, notification titles, messages, context lines and buttons, footer statuses, errors Letterglance writes, the sign-in pages including their `<title>`, the "Chrome account" fallback name.

Not translated: mail content and sender names, account names, "Letterglance", sound names (Yaru, Ocean, Oxygen), model and provider names, key names in shortcut hints (Esc, Shift+S), Gmail search operators, Assist prompts, console messages, and provider error text passed through as received (wrapped in a translated sentence).

### Identifiers first, then text

Before extraction, strings used as identifiers become codes: `REPLY_CANCELLED` becomes a `ReplyCancelledError` class checked with `instanceof`; the reconnect and Chrome sign-in errors carry a `code` field checked instead of their message. Each has a test that passes in English and in Chinese.

### Sentences, plurals and formats

- Whole sentences only. `plural(count, done)` in `useMailActions` becomes one plural key per action (`status.markedRead`, `status.archived`, `status.starred`, …). The privacy paragraph becomes two sentences with `{provider}`. Word order belongs to the translation.
- `time.ts` takes the resolved locale. Each format is a single `Intl.DateTimeFormat` call with the parts needed, so the locale orders them: time of day `{ hour, minute }`; weekday `{ weekday: "short" }`; date `{ month: "short", day }`; snooze within a week `{ weekday: "short", hour, minute }`; snooze further out `{ month: "short", day, hour, minute }`. In `en-US` these match today's output ("9:00 AM", "Sat 9:00 AM", "Dec 24, 9:00 AM"); a test pins each one. Chinese gets "9:00", "周六09:00", "12月24日 9:00" (checked in Node 22).
- `fullTime` keeps a dictionary template, `"{date} at {time}"` in English and `"{date} {time}"` in Chinese, because one `Intl` call writes "Thu, Dec 24, 9:00 AM" and today's text is "Thu, Dec 24 at 9:00 AM".
- "Today", "Yesterday", "Earlier", "just now", "{count} min ago" and "{count} hr ago" stay dictionary entries with plural forms. `Intl.RelativeTimeFormat` writes "5 min. ago" in English, which would change today's text.
- `fullCount` uses `Intl.NumberFormat(locale)`. `compactCount` keeps its English output ("6.5k", rounded down so a count is never overstated); other languages use `Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1, roundingMode: "floor" })`, giving "6563" and "1.2万" in Chinese.
- Quiet hours use `Intl.DateTimeFormat(locale, { hour: "numeric" })`.

### Worker, pages and the toolbar

- `checker.ts` already reads settings before notifying. It builds `t` from `interfaceLanguage` and `chrome.i18n.getUILanguage()` for each batch, so the next notification after a switch is in the new language. Notifications already on screen stay as they are.
- `signin.html` and `add-account.html` keep their markup but their text is set from the dictionary when the page loads (`data-i18n` attributes filled by `src/pages/`), and `<html lang>` is set to match.
- The worker sets the toolbar title with `chrome.action.setTitle` on start and when settings change, so it follows a manual choice. `_locales` provides it before the worker has run.

### `_locales` for what Chrome shows

Still needed, for text Chrome reads from the manifest before any Letterglance code runs:

- `manifest.json` gains `"default_locale": "en"`; `description`, `action.default_title` and the `_execute_action` command description become `__MSG_appDescription__`, `__MSG_actionTitle__` and `__MSG_openCommand__`.
- `public/_locales/en/messages.json` and `public/_locales/zh_CN/messages.json` hold those three. The name stays the literal "Letterglance".
- The Web Store reads the manifest's localized name and description per store language; the long description per language is entered in the developer dashboard, drafted in `store/listing.md`.
- These follow Chrome's language only. That is acceptable: they appear in `chrome://extensions`, the shortcut page and the store, not in the popup.

A test checks that every `__MSG_*__` in the manifest exists in every `messages.json`; Chrome refuses to load an extension with a missing default-locale message. `scripts/package-extension.mjs` must copy `_locales` into the zip.

### CJK typography

`--font` (and the one literal font shorthand in `styles.css`, which moves to `var(--font)`) gains a Chinese stack under `:lang(zh-Hans)`:

```css
:root:lang(zh-Hans) {
  --font: "Atkinson Hyperlegible Next Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI",
          "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", "Source Han Sans SC", system-ui, sans-serif;
}
```

Atkinson stays first, so Latin letters, digits and email addresses keep their shapes; its `unicode-range` excludes CJK, so Chinese characters go to the system face. One typeface in spirit: one Latin face and the platform's standard Chinese UI face, no web font (a CJK web font is several megabytes).

- `<html lang>` follows the resolved language (`en` or `zh-Hans`), so Chrome picks Simplified Chinese glyph shapes and screen readers use the right voice. Mail content keeps whatever Chrome infers.
- Weight carries hierarchy: PingFang has up to Semibold, Microsoft YaHei only Regular and Bold. The existing weights (400, 500, 600, 650) are checked in both; any two levels that collapse to the same face in YaHei get adjusted under `:lang(zh-Hans)` only.
- Chinese text never goes below 11 px at Small. The few smaller sizes (the 9.5 px label in `styles.css`) get a floor under `:lang(zh-Hans)`. Line height at least 1.4 where Chinese wraps. No letter-spacing and no italics on Chinese text.

### Fitting at every size

Because a size is a zoom of a fixed 400 px layout, a string that fits horizontally at Small fits at every size; what grows with longer text is height, tightest at Extra large (441 px).

- **No-wrap spots**: account tabs, the sorting bar, segmented control options, buttons, the header and the footer status bar. They keep `white-space: nowrap` with an ellipsis and a `title` holding the full text, as a safety net only. A translation that triggers the ellipsis fails the check and gets shortened.
- **Length budgets**: keys used in no-wrap spots get a budget in display width (a CJK character counts 2, others 1), measured from the English layout. `tests/unit/i18n.test.ts` checks every translation against its budget.
- **Pseudo-language**: development and demo builds offer a hidden "Pseudo" language that wraps every string in brackets, adds accents and pads it about 40 %. Unbracketed text on screen is a string that was never extracted; an ellipsis is a budget problem. It never ships in the store build.
- **Manual pass**: in the prototype, each view (inbox, glance, a list, search, selection, Peek with a reply open and suggestions, snooze menu, Settings with Advanced open, Login, footer statuses including Undo) at each of the four sizes in English, Chinese and Pseudo. Scrolling regions may scroll; fixed chrome may not grow; nothing exceeds 600 px.

### Keeping it extracted

A unit test scans `src/popup/**/*.tsx` and `src/pages/` for JSX text and `label` / `title` / `placeholder` / `aria-label` / `detail` props containing letters outside a `t()` call, with a short allowlist (brand, sound, model and key names). New hard-coded interface text fails `npm test`.

### IME-safe fields

Every keydown handler in a text field ignores Enter, Escape and arrows while `event.nativeEvent.isComposing` (or `keyCode === 229`) is true: search (`InboxHeader`), account name (`AccountSettings`), reply (`PeekParts`), Additional instructions. Global shortcuts already skip fields; they also skip composing keys. This fixes Chinese and Japanese typing in any interface language.

### Summary language and Assist

- The interface language never changes `summaryLanguage`, and `summaryLanguage` never changes the interface. "Same as the email" stays the default. Reading mail in its language and using Letterglance in Chinese are different choices, and coupling them would surprise one group or the other.
- Summary language options are shown in the interface language ("Japanese" in English, "日语" in Chinese). Only the interface-language select uses each language's own name.
- `prompts.ts` stops borrowing the display labels: it gets its own table of English language names for the prompt, so the prompt text is identical whatever the interface language.
- Assist prompts stay English. Assist errors Letterglance writes are translated.

### Chinese copy

Drafted with the dictionary, then reviewed by the user, who reads Chinese, before release. Principles: plain and quiet like the English; the same terms Gmail's Chinese interface uses for Gmail actions (mark as read, archive, snooze, star), checked against Gmail itself; one term per concept, kept in a short glossary at the top of `zh-Hans.ts`; half-width digits with a space only where Chinese typesetting needs one; Chinese punctuation in Chinese sentences.

## Risks / Trade-offs

- [Chinese Chrome users see Chinese after the update without asking] → That is what "Follow browser" means, and the select is one click away with "English" written in English. Mentioned in the release notes.
- [Every new English string now needs Chinese before `npm run typecheck` passes] → Intended: a half-translated interface is worse than none. The user reads Chinese, so this costs a few words per feature.
- [System CJK fonts vary by platform] → They are the platform's own UI fonts, which users already read everywhere. Checked on macOS and Windows, Linux falls back to Noto.
- [Pseudo-language and budgets miss a real overflow] → The manual pass at every size covers what the checks cannot, and the ellipsis safety net keeps any miss from breaking the layout.
- [Traditional Chinese readers get English] → Better than Simplified for many of them, and a `zh-Hant` dictionary is a later addition.
- [The scan test has false positives] → Small allowlist; the test names the file and line.

## Migration Plan

`interfaceLanguage` defaults through `withSettingsDefaults`, so stored settings need no migration. The boot paint cannot show a stale language: it is dropped while Settings is open, where the language changes, and Chrome's own language only changes across a restart, which clears session storage. A test covers the first case.

## Resolved Questions

Approved as written by the user on 2026-12-08:

1. The AGENTS.md change in the proposal.
2. `zh-TW` and `zh-HK` browsers get English until a Traditional Chinese dictionary exists.
3. The Chinese addresses the user as 你.
4. `privacy.html` stays English in this change.

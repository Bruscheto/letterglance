## Why

Letterglance speaks English only. People who read mail in English but think in another language, and people whose Chrome is in Chinese, get an interface that is harder to glance at than it should be, and the glance is the whole point. Chrome's own `chrome.i18n` cannot fix this on its own: it follows only the browser's language, reads only `_locales` files fixed at install, and offers no way to pick a language inside the extension.

AGENTS.md says "Use English for the interface and all sample content". This change replaces that decision, so it needs the user's approval before any code is written.

## What Changes

- **Language setting.** Settings gains a "Language" group with one select: "Follow browser" (default), English, 简体中文. Each language is listed in its own name, so someone who picked a language they cannot read can still find their way back. Spanish, French, Japanese and others come later, each once its dictionary is complete and reviewed by a reader of that language.
- **One string dictionary for every surface.** Every interface string moves from code into `src/i18n/`: an English source dictionary and a Simplified Chinese one with the same keys, checked by TypeScript. The popup, the sign-in pages and the worker's notifications all read the same dictionary and switch at runtime, without reloading the extension.
- **Plurals, dates, times and numbers through `Intl`.** `Intl.PluralRules`, `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat` and `Intl.NumberFormat` replace the hard-coded `"en-US"` and the `count === 1 ?` branches. Sentences are never assembled from translated fragments.
- **CJK text looks deliberate.** Atkinson Hyperlegible Next has no CJK glyphs. In Chinese the font stack keeps Atkinson for Latin letters and digits and falls back to the system's Chinese UI font (PingFang SC, Microsoft YaHei, Noto Sans CJK SC). No CJK web font is bundled. `<html lang>` follows the interface language so Chrome picks the right glyph shapes, and the smallest text sizes get a floor so Chinese stays readable.
- **Longer strings still fit.** Every view is checked at every popup size (Small to Extra large, within Chrome's 600 px) in every shipped language and in a development-only pseudo-language that makes every string about 40 % longer. Labels in tabs, segmented controls and the footer never wrap; translations get length budgets for those spots.
- **Chinese input works in text fields.** Enter pressed to confirm an IME candidate (pinyin, kana) no longer submits search or renames an account. This affects anyone typing Chinese today, whatever the interface language.
- **`_locales` for what only Chrome shows.** The manifest's description, the toolbar button's default title and the keyboard shortcut's description come from `_locales/en` and `_locales/zh_CN`, so the Web Store listing and `chrome://extensions` match the browser's language. The name stays "Letterglance" in every language. The toolbar title is also set at runtime so it follows a manual choice.
- **Summary language stays separate.** The Assist summary language ("Same as the email" by default) is about the mail, the interface language is about Letterglance; neither changes the other. Assist prompts stay in English whatever the interface language.
- **AGENTS.md decision changes (needs approval).** From: "Use English for the interface and all sample content." To: "Interface text comes only from the string dictionary in `src/i18n/`. English is the source language and the fallback; Simplified Chinese ships with it. A language ships only when its dictionary is complete and a reader of it has reviewed it. Sample mail in the prototype stays English; it is mail, not interface."

## Capabilities

### New Capabilities
- `interface-language`: the language setting and how it is resolved, the shared dictionary, locale-aware formatting, the CJK font fallback, fitting at every popup size, IME-safe text fields, and the `_locales` manifest strings.

### Modified Capabilities
None. The summary language belongs to `add-send-delay-and-summary-options`, which is not archived yet; this change only states that the two settings stay independent.

## Impact

- New: `src/i18n/` (`en.ts`, `zh-Hans.ts`, `index.ts` with `t()`, plural and format helpers, `useT()`), `public/_locales/en/messages.json`, `public/_locales/zh_CN/messages.json`, a pseudo-language for development, `tests/unit/i18n.test.ts`, and a string-scan test that fails on new hard-coded interface text.
- Changed: every component in `src/popup/`, `src/pages/` and the two sign-in HTML files, `src/App.tsx`, `src/ErrorBoundary.tsx`; status and error strings in `src/gmail/`, `src/ai/`, `src/mock/` and `src/shared/` (`glance.ts`, `model.ts` labels, `time.ts`); notifications in `src/extension/checker.ts`; `public/manifest.json` (`default_locale`, `__MSG_*__`); `src/styles.css` and `src/popup/popup.css` (font stack and size floors by `:lang`); `src/shared/types.ts`, `model.ts` and `store.ts` (`interfaceLanguage` setting); `src/ai/prompts.ts` (language names for prompts no longer borrowed from display labels); `src/main.tsx` (dictionary loads with the saved state, before first render).
- `public/boot.js` has no interface strings of its own; the inbox paint it restores is already dropped whenever Settings is open, which is where the language changes. Kept as is, with a test.
- Strings used as identifiers (`REPLY_CANCELLED`, `RECONNECT_MESSAGE`, `startsWith("Chrome sign-in")`) become error codes first, so translating them cannot break logic.
- Store: `store/listing.md` gains a Simplified Chinese listing. `privacy.html` stays English in this change.
- Size: the Chinese dictionary is roughly 15 KB uncompressed. No i18n library is added.
- Sessions working in parallel (needs-you notification, Gmail signature) add strings. Whichever lands second moves its new strings into the dictionary; the string-scan test makes that impossible to miss.
- Depends on `add-send-delay-and-summary-options` (its `summaryLanguage` and Advanced settings are already in the code).

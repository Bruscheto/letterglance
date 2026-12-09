## 0. Before starting

- [x] 0.1 The user approves the AGENTS.md wording and answers the open questions in `design.md` (Traditional Chinese browsers, 你 or 您, `privacy.html`)
- [ ] 0.2 Land or rebase onto the needs-you notification and Gmail signature changes, so their strings are extracted once

## 1. Identifiers before text

- [ ] 1.1 `REPLY_CANCELLED` becomes `ReplyCancelledError`, checked with `instanceof` in `useInboxNavigation.ts`
- [ ] 1.2 Reconnect and Chrome sign-in errors carry a `code`; `checker.ts` checks the code, not the message
- [ ] 1.3 Tests for both, passing with English and Chinese text

## 2. Language setting and dictionary

- [ ] 2.1 `src/shared/types.ts`, `model.ts`: `interfaceLanguage` (`"browser" | "en" | "zh-Hans"`, default `"browser"`), validated on read
- [ ] 2.2 `src/i18n/resolve.ts`: browser language to `Lang` (table in `design.md`) and formatting locale
- [ ] 2.3 `src/i18n/index.ts`: `t()` with `Intl.PluralRules` and placeholders, `tRich()`, English then key fallback, dev-only log
- [ ] 2.4 `I18nProvider` and `useT()`; `<html lang>` follows the resolved language
- [ ] 2.5 Pseudo-language, development and demo builds only
- [ ] 2.6 Tests: resolution table, plural selection in both languages, fallback, placeholder parity, `other` forms, budgets

## 3. Extraction

- [ ] 3.1 `src/popup/`: every component, including `aria-label`, `title`, `placeholder`
- [ ] 3.2 `src/shared/`: `model.ts` size, snooze and summary-language labels become ids; `glance.ts` verdicts; `defaultLabel` fallback
- [ ] 3.3 `src/gmail/`, `src/mock/`, `src/ai/`: status lines and errors Letterglance writes; whole-sentence plural keys replace `plural(count, done)`; sample mail stays English
- [ ] 3.4 `src/App.tsx`, `src/ErrorBoundary.tsx`, privacy paragraph and font credit (`tRich`)
- [ ] 3.5 `src/pages/`, `signin.html`, `add-account.html`: text and `<title>` from the dictionary, `lang` set
- [ ] 3.6 `src/extension/checker.ts`: notifications (titles, messages, context lines, "Mark as read", reply not sent) through `t` built from settings
- [ ] 3.7 `src/ai/prompts.ts`: own English language-name table; prompts unchanged in every interface language
- [ ] 3.8 Confirm `public/boot.js` has no interface strings; test that changing the language leaves no paint in the old language
- [ ] 3.9 String-scan test over `src/popup/` and `src/pages/` with a short allowlist

## 4. Formats

- [ ] 4.1 `src/shared/time.ts`: locale parameter, single `Intl.DateTimeFormat` call per format; dictionary entries for Today, Yesterday, Earlier, just now, minutes and hours ago
- [ ] 4.2 `fullCount` via `Intl.NumberFormat`; `compactCount` keeps English, `Intl` compact with floor rounding otherwise
- [ ] 4.3 Quiet hours labels via `Intl.DateTimeFormat`
- [ ] 4.4 Tests: every English output identical to today's; Chinese outputs pinned

## 5. Chinese dictionary

- [ ] 5.1 Glossary at the top of `zh-Hans.ts`, Gmail action terms checked against Gmail's Chinese interface
- [ ] 5.2 Complete `zh-Hans.ts`; `npm run typecheck` passes
- [ ] 5.3 The user reviews every string in the prototype

## 6. Typography

- [ ] 6.1 `--font` Chinese stack under `:lang(zh-Hans)`; the literal font shorthand in `styles.css` uses `var(--font)`
- [ ] 6.2 Chinese size floor of 11 px at Small, line height at least 1.4 where it wraps, no letter-spacing or italics
- [ ] 6.3 Check weight levels on macOS (PingFang SC) and Windows (Microsoft YaHei); adjust collapsed levels under `:lang(zh-Hans)` only

## 7. Settings, IME, toolbar and manifest

- [ ] 7.1 Language group before Appearance: globe icon, select with "Follow browser (…)", "English", "简体中文"
- [ ] 7.2 IME: ignore Enter, Escape and arrows while composing in search, account name, reply and Additional instructions; global shortcuts skip composing keys
- [ ] 7.3 `chrome.action.setTitle` on worker start and on settings change
- [ ] 7.4 `public/_locales/en` and `zh_CN` (`appDescription`, `actionTitle`, `openCommand`); manifest `default_locale` and `__MSG_*__`; packaging copies `_locales`
- [ ] 7.5 Test: every manifest `__MSG_*__` key exists in every `messages.json`

## 8. Fit and checks

- [ ] 8.1 No-wrap spots get ellipsis and `title` as a safety net
- [ ] 8.2 Manual pass in the prototype: every view in `design.md` at Small, Medium, Large and Extra large, in English, Chinese and Pseudo; nothing over 600 px, no fixed chrome grows, no ellipsis in English or Chinese
- [ ] 8.3 Load the built extension with Chrome in Chinese and in English: popup, notifications, sign-in pages, toolbar title, `chrome://extensions` description and shortcut name
- [ ] 8.4 `store/listing.md`: Simplified Chinese listing; release note about "Follow browser"
- [ ] 8.5 Record the new language decision in `AGENTS.md`, replacing "Use English for the interface and all sample content"
- [ ] 8.6 `npm run build`, `npm test` and `npm run test:sites` pass

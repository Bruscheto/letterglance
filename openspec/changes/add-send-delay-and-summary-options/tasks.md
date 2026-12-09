## 0. Before starting

- [ ] 0.1 Archive `add-glance` so the `ai-assist` delta to "Explain what needs the user" applies to a real spec
- [ ] 0.2 With a real account, confirm `drafts.create` with `threadId`, then `drafts.send`, lands in the same thread with `In-Reply-To` and `References` intact

## 1. Settings model

- [x] 1.1 `src/shared/types.ts`: add `sendDelay`, `summaryLanguage`, `summaryDetail`, `assistInstructions` to `Settings`; `SummaryLanguage` type
- [x] 1.2 `src/shared/model.ts`: defaults (5, "email", "brief", ""); remove `SEND_DELAY_MS`
- [x] 1.3 `src/shared/store.ts`: validate the new fields when reading (unknown values to default; instructions trimmed, control characters removed, at most 500)
- [x] 1.4 Unit tests for the validation

## 2. Sending through the worker

- [x] 2.1 `src/gmail/client.ts`: `createReplyDraft`, `sendDraft`, `deleteDraft`, reusing `replyMime`
- [x] 2.2 `src/extension/outbox.ts`: pending sends in `chrome.storage.session` (`lg:outbox`), timers, `outbox` alarm, send-past-due on every worker start, cancel
- [x] 2.3 `src/extension/background.ts`: `send-later` and `cancel-send` messages, alarm handler, failure notification ("It's in Drafts") with Open in Gmail
- [x] 2.4 `src/gmail/useMailActions.ts`: create the draft, hand it to the worker, Undo deletes it and cancels; Off sends directly with no Undo
- [x] 2.5 Popup reopened mid-window shows "Sending reply…" with Undo for the pending send
- [x] 2.6 `src/mock/useMockMail.ts`: same flow in the prototype, timed by `sendDelay`
- [x] 2.7 Tests: send after the window, Undo cancels, past-due send on worker start, failed send leaves the draft and notifies, Off sends at once

## 3. Assist prompts

- [x] 3.1 `src/ai/prompts.ts`: build summary, replies and asks system prompts from parts (detail, language, instructions, format rules, `UNTRUSTED` last)
- [x] 3.2 `checkSummary` keeps line breaks; Peek shows the summary with `white-space: pre-line`
- [x] 3.3 `src/ai/useAssist.ts` and the asks cache: keys include language, detail and an instructions hash
- [x] 3.4 Pass the options to the Anthropic, OpenAI and mock providers
- [x] 3.5 Tests: prompt order (instructions before format rules and `UNTRUSTED`), instructions absent from asks and search, cache key changes with each option

## 4. Settings UI

- [x] 4.1 Assist card: Summary language select; move the saved-key model picker out
- [x] 4.2 Advanced group at the end of Settings, folded on each open: Undo send, then (with a key) Model, Summary detail, Additional instructions
- [x] 4.3 Check every popup size stays within 600 px with Advanced open (Settings scrolls)
- [x] 4.4 Keyboard: Advanced opens with Enter or Space, focus ring per `--ring`

## 5. Disclosures and checks

- [x] 5.1 `privacy.html` and `store/listing.md`: reply briefly kept as a Gmail draft; additional instructions sent with Assist requests
- [x] 5.2 Record the decisions in `AGENTS.md` (Advanced section contents, Undo send default)
- [x] 5.3 `npm run build`, unit tests and `npm run test:sites` pass
- [ ] 5.4 With a real account in the extension: close the popup inside the window and confirm the reply arrives (the prototype flow is checked)

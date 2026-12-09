## Why

Replies already wait 5 seconds so Undo can stop them, but the wait runs in the popup. If the popup closes during those 5 seconds, which is what a glance does, the timer dies with it and the reply is never sent, with no message saying so. The window is also fixed: some people want longer to catch a mistake, others want no wait at all.

Assist summaries always come back in the email's language and at one length. A person who reads English mail but thinks in Chinese gets an English summary, and there is no way to say "lead with amounts" or "keep replies casual" short of editing the code.

Settings has grown to six groups. Adding these options to the top level would make the everyday choices harder to find.

## What Changes

- **Replies are never lost by closing the popup.** Pressing Send saves the reply as a Gmail draft at once, and the background worker sends that draft when the Undo window ends. Undo deletes the draft. If the browser closes inside the window, the reply stays in Gmail's Drafts instead of disappearing.
- **Undo send window is a choice.** Off, 5, 10, 20 or 30 seconds. 5 seconds stays the default. Off sends at once and offers no Undo.
- **Summary language.** "Same as the email" (default), or one of English, Simplified Chinese, Traditional Chinese, Spanish, French, German, Japanese, Korean. It applies to summaries and "what it asks" lines. Reply suggestions keep matching the email, since the reply goes to its sender.
- **Summary detail.** "Brief" (today's one to three sentences, default) or "Detailed" (up to five short points, keeping every date, time, amount and deadline).
- **Additional instructions.** One text box, at most 500 characters, added to the summary and reply-suggestion prompts. It cannot replace the built-in prompt: the safety line about untrusted mail, the output format and the length limits always apply after it. The glance's "what it asks" lines and search ignore it, so the verdict stays predictable.
- **An Advanced section.** One folded group at the end of Settings holds the Undo send window, the Assist model, summary detail and additional instructions. Summary language stays in the Assist card, since it is the option most people with Assist will want.

## Capabilities

### New Capabilities
- `replies`: the Undo send window and sending that survives the popup closing.
- `settings`: the Advanced section.

### Modified Capabilities
- `ai-assist`: summaries follow the chosen language and detail; summaries and reply suggestions include the user's additional instructions; "what it asks" lines follow the chosen language; the reply composer's Undo window follows the new setting.

## Impact

- Gmail: `drafts.create`, `drafts.send` and `drafts.delete`. Covered by the existing `gmail.modify` scope, so no new permission.
- New: `src/extension/outbox.ts` (worker: pending sends, timers, alarm fallback).
- Changed: `src/gmail/client.ts` (draft calls, reusing `replyMime`), `src/gmail/useMailActions.ts` and `src/mock/useMockMail.ts` (hand the send to the worker; Undo cancels it there), `src/extension/background.ts` (messages and alarm), `src/shared/types.ts` and `src/shared/model.ts` (`Settings` gains `sendDelay`, `summaryLanguage`, `summaryDetail`, `assistInstructions`; `SEND_DELAY_MS` becomes the default), `src/ai/prompts.ts` (prompt options), `src/ai/useAssist.ts` (cache keys include the options), `src/popup/Settings.tsx` and `src/popup/AssistSettings.tsx` (Advanced section, new controls).
- Disclosures: `privacy.html` and `store/listing.md` mention that a reply is briefly a Gmail draft, and that additional instructions are sent with Assist requests.
- Depends on `add-glance` being archived first, so the delta to "Explain what needs the user" applies to a real spec.

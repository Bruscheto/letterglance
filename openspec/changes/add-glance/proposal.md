## Why

Most opens of Letterglance are a glance: the person wants to know whether anything needs them, and then to leave. Today the popup answers with a full unread list, so they still have to scan 20 or 30 rows to reach "no". The unread count on the badge works like a guilt counter: it rarely matches the two or three messages that actually need a reply.

The glance should answer that question before the list does, and let the person close the popup in a few seconds without worrying that they missed something.

## What Changes

- **A verdict at the top of the inbox.** One line, above the list and under the sorting bar: "Nothing needs you.", "1 needs you." or "3 need you."
- **Needs you first.** Messages that need the user sit directly under the verdict, each with a short reason ("You've written to Dana before"). Everything else folds into one row, "28 others can wait", that opens in place.
- **Decided by rules, without AI.** A message needs you when a person (not an automated or bulk sender) wrote to you directly, and you have written to them before, starred their mail, or Gmail marked it important. This works for every user, costs nothing and sends nothing to a third party.
- **It adapts per sender, cautiously.** Replying to or starring someone's mail promotes them. Only the user's own "Doesn't need me" demotes a sender; "Always show <name>" pins one. These choices are saved as two hidden Gmail labels in the user's account, not on disk, and listed in Settings, where each can be removed.
- **A badge that counts what needs you.** A new badge mode, "Needs you", becomes the default: it counts messages that need you and that you have not seen at a glance yet. With nothing new to act on, the toolbar shows no number.
- **Glancing changes nothing in Gmail.** Opening the popup marks nothing read and archives nothing. Seeing a message in the verdict clears it from the badge only.
- **With Assist on, an optional "what it asks" line.** A new Assist switch, "Explain what needs me", replaces the snippet of each needs-you message with one sentence stating what it asks and by when. Its requests run when the popup opens, for at most 5 messages, using only sender, subject and snippet. It has its own consent text beside the switch; the main Assist consent is unchanged.
- **Disclosures.** Update `privacy.html` and `store/listing.md` for the new Assist request and the new badge default.

## Capabilities

### New Capabilities
- `glance`: the verdict, the needs-you rules, per-sender feedback, the folded others row, the "Needs you" badge and the seen state.

### Modified Capabilities
- `ai-assist` (from `add-ai-assist`, not yet archived): requests may also start when the popup opens, for the needs-you messages only, when the user turned on "Explain what needs me". Results may be kept in `chrome.storage.session` so reopening the popup does not send them again.

## Impact

- Gmail metadata: add the `To`, `Cc` and `List-Id` headers to `METADATA_HEADERS` in `src/gmail/client.ts`, and read the `IMPORTANT` and `CATEGORY_*` labels. One id-only `in:sent` lookup per new sender, cached for the browser session.
- New: `src/shared/glance.ts` (rules and verdict, shared by the popup, worker and prototype), a verdict and others row in `src/popup/MessageList.tsx` and `InboxView.tsx`.
- Changed: `src/shared/badge.ts` and `src/shared/types.ts` (`BadgeMode` gains `"needs"`), `src/extension/checker.ts` (badge), `src/gmail/firstPaint.ts` and `public/boot.js` (the verdict paints instantly), Settings badge choices, the Assist card, `src/ai/` (one new task).
- Depends on `add-ai-assist` being archived first, so the `ai-assist` delta applies to a real spec.

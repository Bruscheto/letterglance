## Context

`useMailActions.reply` waits `SEND_DELAY_MS` (5 s) with `setTimeout` in the popup, then calls `messages.send`. The footer shows "Sending reply…" with Undo, which clears the timer. Chrome destroys the popup's page the moment it closes, so a reply sent just before closing is silently dropped. The glance makes closing quickly the normal case.

Assist prompts live in `src/ai/prompts.ts` as fixed system strings. Each ends with the `UNTRUSTED` line, and every answer goes through a structured-output schema and a `check*` validator. Summaries are cached in popup memory per `provider:model:messageId`; "what it asks" lines in `chrome.storage.session` with the same key shape.

Settings are one object in `chrome.storage.local` (`DEFAULT_SETTINGS` merged over what is stored), shared by the popup and the worker.

## Goals / Non-Goals

**Goals**
- A reply the user sent is sent, or visibly kept, whatever happens to the popup.
- Let people choose the Undo window, the summary language and length, and add a few words of their own to Assist.
- Keep the everyday Settings as short as it is today.

**Non-Goals**
- Replacing or showing the built-in prompts. Their format rules and safety line are what make the output parseable and safe.
- Instructions for the glance's "what it asks" lines or for search.
- Interface languages. A separate change: it touches every string, the font and the layout at each size.
- Scheduled send ("send tomorrow at 9").
- Signatures. Reply suggestions stay signature-free; the user's Gmail signature is not applied today either.

## Decisions

**Send through a Gmail draft, timed by the worker.** On Send, the popup:
1. calls `drafts.create` with the reply MIME (`replyMime`, unchanged) and the thread id,
2. sends the worker `{ type: "send-later", accountId, draftId, dueAt }`,
3. shows "Sending reply…" with Undo in the footer.

The worker keeps pending sends in `chrome.storage.session` under `lg:outbox` as `{ draftId, accountId, threadId, to, messageId, signatureChars, dueAt }`, one key per reply, sets a `setTimeout` for each, and also a `chrome.alarms` alarm `outbox` for the earliest `dueAt`. When a send is due it calls `drafts.send` and removes the entry. On every worker start (`onStartup`, the alarm, any message) it sends whatever is past due, so a worker that Chrome stopped mid-window still sends, at most about 30 s late (the alarm's minimum delay).

Undo, from the popup, deletes the draft (`drafts.delete`) and tells the worker `{ type: "cancel-send", draftId }`; the worker clears the timer and the entry. The text goes back into the reply box as today. If the popup reopens during a window, it reads `lg:outbox` and shows "Sending reply…" with Undo for each pending send. The text is no longer in the popup, so this Undo reads it back from the draft (`drafts.get?format=raw`), drops the signature using the character count kept with the entry, deletes the draft, and puts the text in that message's reply box. If Gmail can't return the text, the reply stays in Drafts. Undo first takes the entry out of the outbox; if the worker already took it, the footer says it is too late.

Why a draft: the reply text then lives only in Gmail, never in our storage, so "mail content never goes to disk" holds with no exception, and a browser that closes mid-window leaves the reply in Drafts rather than losing it. The outbox entry holds ids only, in session storage, like the glance caches. The cost is one extra request per reply, and the draft shows in Gmail's Drafts on other devices for a few seconds.

Alternative considered: hand the text itself to the worker and keep it in `chrome.storage.session`. One request fewer, but a browser that closes in the window loses the reply, and the reply text would sit in our storage.

Failure: if `drafts.create` fails, nothing is pending; the footer shows the error and the text stays in the reply box (today's behaviour). If `drafts.send` fails, the draft stays in Gmail, the entry is removed, and the worker shows a notification "Your reply to <name> wasn't sent" / "It's in Drafts in Gmail."; clicking it opens the thread in Gmail. Notifications respect the existing notification settings except that this one ignores quiet hours, since it reports the user's own action.

**Off means no draft.** With the window off, Send calls `messages.send` directly, as today minus the wait, and the footer shows "Reply sent" with no Undo.

**Settings shape.**

```ts
interface Settings {
  // existing fields…
  sendDelay: 0 | 5 | 10 | 20 | 30;          // seconds, default 5
  summaryLanguage: "email" | SummaryLanguage; // default "email"
  summaryDetail: "brief" | "detailed";       // default "brief"
  assistInstructions: string;                // default "", at most 500 characters
}
type SummaryLanguage = "en" | "zh-Hans" | "zh-Hant" | "es" | "fr" | "de" | "ja" | "ko";
```

Stored values are validated when read: an unknown value falls back to its default, and instructions are trimmed, stripped of control characters other than line breaks, and cut to 500 characters. The instructions box saves as typed after a short pause and tidies the text when it loses focus, so nothing changes under the cursor. These are the user's words, not mail content, so `chrome.storage.local` is fine. `SEND_DELAY_MS` goes; the worker and the mock read `sendDelay`.

**Prompt assembly.** `prompts.ts` builds the summary and reply system prompts from parts instead of fixed strings:

```
<role and task>
<detail rule>              summary only: brief or detailed
<language rule>            summary: "in the email's language" or "in <language name>"
                           replies: always the email's language
The user adds: """<instructions>"""      only when not empty
<format rules>             plain text, no preamble / no subject, signature or placeholders
<UNTRUSTED>
```

The user's text sits between delimiters and before the format rules and the safety line, so the fixed rules come last and win. The schemas and validators do not change, except that `checkSummary` allows "Detailed" summaries up to `MAX_SUMMARY_CHARS` (1200, unchanged) and keeps line breaks. Peek shows the summary with `white-space: pre-line`.

The asks prompt gains only the language rule. Instructions never reach it or the search prompt.

**Cache keys include the options.** A summary made in English must not be reused after switching to Chinese. The summary cache key becomes `provider:model:lang:detail:hash(instructions):messageId`; the asks key `provider:model:lang:messageId`. The hash is a short FNV-1a of the instructions, enough to tell versions apart, never sent anywhere. Old asks lines simply stop matching and age out with the session.

**Advanced section.** A group at the end of Settings, titled "Advanced", folded each time Settings opens, like the glance's others row. Inside, in this order:
1. Undo send: a select (Off, 5 seconds, 10 seconds, 20 seconds, 30 seconds).
2. Assist, shown only when a key is saved: Model (moved out of the Assist card), Summary detail (segmented: Brief, Detailed), Additional instructions (textarea, 4 rows, counter shown only past 400 characters, placeholder "For example: Mention amounts first. Keep replies friendly and short.").

The Assist card keeps provider, key, consent, "Explain what needs me", Summary language (select) and Remove. During setup the model picker stays in the setup card, because choosing a model is part of turning Assist on.

No all-caps, no middle dots, monochrome section icon, visible labels, as in the rest of Settings.

## Risks / Trade-offs

- [The draft appears briefly in Gmail's Drafts] → Acceptable, and it is how the reply survives. Disclosed in `privacy.html`.
- [A stopped worker sends up to ~30 s late] → Only when Chrome stopped the worker mid-window; the alarm then sends it. Still sent, never lost.
- [Instructions can push the model against the safety line] → They are the user's own words about their own mail, come before the fixed rules, and outputs still pass the schema and validators. Untrusted mail cannot write them.
- [Translated summaries lose exact wording] → The language rule keeps names, quoted text, amounts and dates as written. "Same as the email" stays the default.
- [Moving the model picker into Advanced] → People who want another model look once; everyone else sees a shorter card.

## Migration Plan

New settings fields default through the existing `{ ...DEFAULT_SETTINGS, ...stored }` merge, so stored settings need no migration. A reply pending in the old popup timer when the update installs is lost exactly as today; nothing to migrate.

## Open Questions

- Does `drafts.send` on a draft created with `threadId` keep `In-Reply-To` and the thread? Expected yes; confirm with a real account in task 0.2.

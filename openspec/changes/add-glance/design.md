## Context

The user chose the glance as Letterglance's main use case (AGENTS.md, Dec 2026). A glance is a few seconds long and asks one question: does anything need me? The popup already has what this needs: an instant first paint from `chrome.storage.session`, a background worker that checks mail on an alarm, an automated-sender test (`isAutomated`) and a "people" badge mode. Assist (`add-ai-assist`) is bring-your-own-key and, until now, sends nothing unless the user picks an action on a specific message.

## Goals / Non-Goals

**Goals**
- Answer "does anything need me?" in the first line the user reads, including on the instant-open paint.
- Let the user close the popup with confidence when the answer is no.
- Work fully without AI. Assist only makes the answer clearer.
- Change nothing in Gmail by looking.

**Non-Goals**
- Catch-up triage of a backlog (groups, bulk "Mark 14 read"). A later change.
- Notifications filtered by "needs you", daily digests, any Assist request from the background worker.
- Content rules on keywords (money, deadlines, security). They misfire too often to be trusted without a model.
- Learning from anything other than the per-sender signals below (no global scores, no model training).
- Domain-wide rules ("everyone at acme.com"). Per address only.

## Decisions

**The rule.** A message *needs you* when all of these hold:
1. It is unread and in the inbox.
2. A person sent it: `isAutomated` is false, and there is no `List-Id` or `List-Unsubscribe` header.
3. It was sent to you directly: one of the account's addresses is in `To`, not only in `Cc` or not at all (list or Bcc mail).
4. You know them, or Gmail thinks it matters: you have sent mail to this sender before, you have starred mail from them before, or the message has Gmail's `IMPORTANT` label and is not filed under Promotions, Social, Updates or Forums.

Until 0.3.0 mail in those categories never needed the user. In one school mailbox Gmail had filed 38 of 40 recent conversations there, and earlier an office's answer to the user's own email, so the glance and its notifications stayed silent. Knowing the sender now outweighs the category.

Per-sender overrides come before the rule: a sender set to *Always show* needs you for every unread inbox message, whatever rules 2–4 say; a sender set to *Doesn't need me* never does, even when Gmail marks the message important.

The rule lives in `src/shared/glance.ts` as a pure function `needsYou(message, context)` returning `{ needs: boolean; reason?: GlanceReason }`, so the popup, the worker and the prototype give the same answer and it can be unit tested.

Alternatives considered: Gmail's `IMPORTANT` label alone (too noisy, it marks most newsletters from senders you open); every direct mail from a person (cold sales mail would land in "needs you" and break trust in the verdict).

**Correspondents.** "You have written to them before" is one id-only call, `messages.list?q=in:sent to:<address>&maxResults=1`, made once per new sender that already passes rules 1–3. Results are cached per account in `chrome.storage.session` under `lg:correspondents:<accountId>` as `{ [address]: boolean }`, so they never reach disk and a Chrome restart asks again. Replying to someone from "others" makes them a correspondent, so the next message from them needs you without any extra step.

**Feedback: promote freely, demote only when asked.** Missing a message that mattered costs far more than one extra row, so the two directions are not symmetric.

- *Implicit signals only promote.* Replying (through Gmail's Sent folder) and starring (an id-only `from:<address> is:starred` lookup, made only when the Sent lookup finds nothing) need no storage of ours. Learning from repeated opens is dropped: without local storage it would either forget on restart or write to Gmail without the user asking.
- *Only an explicit action demotes.* Archiving or marking read without opening never demotes anyone, because people do that to FYI mail from people who still matter.
- *Explicit controls, per sender.* On a needs-you row: "Doesn't need me". On a message in the others row: "Always show <first name>". Rows had no menu, so each glance row gains one quiet "…" button in its hover actions, holding that one choice. Both put a confirmation with Undo in the footer ("Dana moved to others", "Stripe will always show first").

**Adjusted senders live in Gmail labels.** Mail content never goes to disk, with no exception (AGENTS.md, Dec 2026), so Letterglance stores no sender list of its own. Instead each account gets two Gmail labels, created on first use and hidden from Gmail's label list and message list (`labelListVisibility: labelHide`, `messageListVisibility: hide`):

- `Letterglance/Always show`
- `Letterglance/Doesn't need me`

Choosing an action adds that label to the message it was chosen on, and removes the other label from that sender's messages. The choice therefore lives next to the mail, survives restarts and follows the user to other computers. `gmail.modify` already covers creating and applying labels, so no scope is added.

To read the choices, the popup and the worker list message ids with each label (`labelIds=<id>`, at most 100), load the `From` header of each, and build two sender sets. The sets and the id-to-sender map are cached per account in `chrome.storage.session` under `lg:senders:<accountId>`, updated at once when the user acts, and rebuilt after a Chrome restart.

Settings has an "Adjusted senders" section in each account card, built from the same sets, listing each address with its mode ("Always show" or "Doesn't need me") and a Remove action. Remove takes the label off every message from that sender that has it. Undo in the footer does the same. Removing an account from Letterglance leaves its labels in Gmail; the README says how to delete them there.

**Reasons, in this order of preference.** "You asked to always see Dana", "You've written to Dana before", "You starred Dana's mail before", "Gmail marked this important". The first name comes from the sender's display name. No middle dots and no icons.

**Verdict copy.**
- None: "Nothing needs you." Below it, quieter: "28 others can wait", or nothing when the inbox has no unread mail.
- One: "1 needs you."
- More: "3 need you."

The verdict sits under the sorting bar and above the list, in body weight `--weight-strong`, ink color. It scopes to the current account tab, and across all accounts on All. Needs-you rows keep their account color as usual.

**The others row.** One row, "28 others can wait", folds every other unread message. Choosing it (click or `Enter`) opens the list in place under it, in the usual order. The open or closed state lasts for the popup session only; each open starts folded. When nothing needs you, the folded row is the whole list, so a glance shows two lines.

**Seen state and the badge.** A needs-you message counts as *seen* once the verdict showing it has been on screen. Seen ids are kept in `chrome.storage.session` under `lg:glanced` (pruned to messages still unread on each check), so after a Chrome restart unhandled needs-you mail counts on the badge again. The new badge mode `"needs"` counts needs-you messages that are not seen. It becomes the default for new installs; existing settings keep their mode. A seen message stays in the needs-you section until it is read, archived or snoozed.

**Instant paint.** The boot paint (`firstPaint.ts`) already saves the inbox markup, so the verdict and the folded row are in it with no extra storage. The popup also reads the glance caches and seen ids before its first render (`startup.ts`), so React's first frame matches the paint.

**Assist: "Explain what needs me".** A switch in the Assist card, off by default, with its own consent text beside it; turning it on is the consent and is saved with the Assist record. `CONSENT_VERSION` stays as it is, because the main consent text ("Nothing is sent in the background") is still true for everyone who leaves the switch off. The switch text:

> When the popup opens, Letterglance sends the sender, subject and preview of up to 5 messages that need you to Claude using your key, and shows one line about what each asks of you.

The new `Assistant.explainAsks(messages)` call takes `AssistMessage` items without bodies (sender, subject, Gmail snippet) and returns `{ id, ask }[]` through structured output, each `ask` one line of at most 120 characters. Invalid output for a message means that message keeps its snippet; nothing else changes. Results are cached in `chrome.storage.session` under `lg:asks` by `provider:model:messageId`, so reopening the popup sends nothing again. The ask replaces the snippet in the row, so row height is unchanged and every popup size stays within 600px.

**No repeated requests.** The rules live in `src/ai/explain.ts` and are kept in `chrome.storage.session` with the lines:
- Nothing is sent until the stored lines have been read, so a message explained in an earlier opening is never sent again.
- A message that came back without a usable line is marked tried and not sent again this browser session.
- A rejected key or a model the account can't use pauses sending until the key, model or consent changes; a busy or out-of-credit provider pauses it for 10 minutes; offline simply tries again at the next opening.
- A request on its way blocks the same messages from being sent again by a later render.

Requests happen only from the open popup, never from the worker. This is the one change to the `ai-assist` rule "Requests happen only on a user action": opening the popup counts as the user action, only when this switch is on.

## Risks / Trade-offs

- **A false "Nothing needs you."** is the worst outcome: it teaches the user not to trust the glance. Mitigation: the rule stays narrow but visible ("others can wait" is one click away), and replying to someone fixes them for next time. The rule is easy to tune in one file.
- **New sender lookups on each check** cost Gmail quota. Mitigation: only senders that pass rules 1–3 are looked up, once per browser session, and the starred lookup runs only when the Sent lookup finds nothing.
- **Letterglance writes labels into the user's Gmail.** Only on an explicit action, with hidden labels whose names say where they came from, disclosed in `privacy.html` and removable from Settings or Gmail.
- **Label lookups cost quota.** Mitigation: one labelled-ids call per label per account, plus `From` for labelled messages not seen before, cached for the browser session.
- **"Doesn't need me" hides something important later.** Mitigation: the sender still appears in others, the Settings list shows the choice, and Undo is offered at the moment of the action.
- **`To` versus aliases.** A user who receives mail at an alias or a forwarding address would miss rule 3. Mitigation: use the account's send-as addresses (`users.settings.sendAs`), fetched once and cached with the account. See open questions.
- **Changing the default badge** surprises nobody yet because the store release has not shipped.
- **The Assist switch widens what is sent without a per-message click.** Mitigation: it is opt-in, has its own consent, sends no bodies, and is capped at 5 messages per open.

## Open Questions

- Whether `users.settings.sendAs` needs a new scope. `gmail.modify` should cover reading send-as settings; verify before relying on it, otherwise fall back to the primary address.
- Whether the existing "people" list mode stays once the glance exists, or folds into it.
- Whether the badge should also count seen-but-unhandled needs-you mail after a long gap (for example the next morning).

## Context

The popup has one overlay pattern: the Keyboard shortcuts sheet (`Shortcuts` in `src/popup/Overlays.tsx`), a bottom sheet over a scrim, opened from the footer, closed with Esc or a click outside, scrolling inside the popup at every size. Settings is a scrolling column of cards; grey `setting-detail` lines sit under most controls.

Assist consent today: the setup card shows the consent paragraph and the key-storage line above "Agree and turn on", whose click requests host permission (before any `await`, so Chrome sees the gesture), checks the key, then saves config with `CONSENT_VERSION`. Once saved, the card shows the consent paragraph again, and the "Explain what needs me" switch carries its own disclosure plus "Turning this on is your consent." After a consent-version change, the card offers "Agree and turn on" again.

## Goals / Non-Goals

**Goals**
- Full disclosure, on screen, at each moment of consent.
- The same text findable later in one place.
- Settings cards that show controls; help one hover or focus away.

**Non-Goals**
- Changing what is sent, when or to whom, or the consent text itself (so `CONSENT_VERSION` stays).
- A first-run tour or onboarding screens. The login screen already carries the privacy note at first run.
- A separate extension page for the policy. The full policy stays `privacy.html` (store listing); this is the in-popup summary.

## Decisions

**One sheet component, two uses.** A `Sheet` (title, body, optional actions) generalised from `Shortcuts`: scrim, `role="dialog"` with `aria-label`, focus moves into it on open and back to the control that opened it on close, Esc and a scrim click close it. Shortcuts uses it too, so the three sheets behave alike.

**Consent sheet.** Opened by:
- the setup card's primary button, now "Turn on" (with a key typed),
- "Agree and turn on" in the saved card after a consent update,
- the "Explain what needs me" switch, when turning it on (turning it off needs no sheet).

Body: the consent text for that feature with the provider's name, then for Assist setup the key line ("Your key is stored encrypted in this browser, and you pay {provider} for what you use."). Actions: primary "Agree and turn on", secondary "Cancel". Only the primary button turns the feature on; for setup its click is the gesture that requests host permission, exactly as today's button. While the key is checked the sheet stays open with "Checking the key…", and a failure is shown in the sheet, so the user sees why without hunting for it. Closing by Esc, scrim or Cancel leaves everything off and the typed key in the field.

The switch shows its real state: it stays off while the sheet is open and turns on only after "Agree and turn on".

**About your data sheet.** Opened from a quiet "What's sent" text link in the Assist card and an "About your data" row at the end of Settings (where the privacy paragraph was, above the credits). Sections, each a heading and two or three short lines:
1. What Letterglance reads: sender, subject and preview of unread mail; a message's text when you open it.
2. Where mail goes: straight from Google to this browser; no Letterglance server; mail text kept only in session memory, cleared when Chrome closes.
3. What is kept on this device: settings, account names and colors, snoozed message ids and wake times.
4. Assist (shown only with a key saved; otherwise one line saying Assist is off and sends nothing): Summarize and Suggest send that message's sender, subject and text; search sends what you type; Explain what needs me (when on) sends the sender, subject and preview of up to 5 messages that need you each time the popup opens; additional instructions go with summaries and suggestions; nothing is sent in the background; the provider and where the key is kept.

It reads the current state (provider, Explain on or off), so it describes this user's setup rather than every option. A "Full privacy policy" link appears once the hosted policy URL exists (a constant filled in with the store listing's TODO); until then the sheet has no link.

**Help behind info icons.** `FieldLabel` renders a control's label with an optional `InfoTip` at the right end of the label row; switch rows put the tip right after the label text, since the switch holds the right edge. `InfoTip` is a 20 px icon button (`aria-label` "About {label}") with a tooltip (`role="tooltip"`, linked by `aria-describedby`) shown on hover and on keyboard focus, right-aligned under the icon, at most 240 px wide, in the surface color with the menu shadow. Esc hides it. Tooltips hold plain text only, never links, so nothing in them needs a click.

| Place | Now | After |
| --- | --- | --- |
| Toolbar badge | "Needs you" clears after you see the messages here. | info tip |
| Notify me about | one line per choice | info tip (the chosen mode's line) |
| Quiet hours | No notifications or snooze reminders at these times. The badge still updates. | info tip |
| Mark as read when I open a preview | When off, mail stays unread until you mark it as read. | removed |
| Popup size | Scales text and controls. You can also press + or − anywhere in Letterglance. | info tip |
| Assist, off | Summaries, reply suggestions and plain-language search, using your own OpenAI or Claude API key. | info tip on "AI provider" |
| Assist, setup | key advice with link; consent paragraph; key line | key advice stays (link); consent and key line move to the consent sheet |
| Summary language | For summaries and the line about what a message asks. Suggested replies stay in the email's language. | info tip |
| Assist, saved | consent paragraph | removed; "What's sent" link |
| Explain what needs me | full disclosure + consent sentence | info tip: One line about what each needs-you message asks, when the popup opens. |
| Summary detail | Detailed gives up to five points and keeps every date and amount. | info tip |
| Additional instructions | Added to summaries and suggested replies, and sent with them. | info tip |
| Undo send | How long a reply waits before it is sent … even if you close Letterglance. | info tip |
| End of Settings | privacy paragraph | "About your data" row |

The Chinese dictionary gets the same changes; the length budgets in `tests/unit/i18n.test.ts` gain the new link and row labels.

**Why sheets rather than a separate tab page.** A sheet keeps the user in the popup at the moment of choice and needs no new extension page, permission or route. The popup's sizes already cover sheets (they scroll inside the 600 px limit).

## Risks / Trade-offs

- [Consent text is one click further away after setup] → It is shown in full at each consent, and "What's sent" sits in the card. The store's prominent-disclosure rule asks for disclosure before collection and affirmative consent, which the sheet gives.
- [A second step to turn Assist on] → The step is the same click count as today (type key, press button, agree), with the text now in front of the agree button instead of above it.
- [The switch that opens a sheet may feel indirect] → It is the one switch that needs consent, and staying off until confirmed is honest about its state.
- [About sheet drifts from what the code does] → Its text lives in the dictionary next to the consent text; a unit test checks that it names each provider and the 5-message limit from `MAX_ASKS`.

## Migration Plan

No stored data changes. Users who already consented keep their consent; they simply see a shorter card.

## Open Questions

- Should the consent sheet also open the first time the popup shows Assist controls after an update that shortened the card? Proposed: no; nothing about their consent changed.

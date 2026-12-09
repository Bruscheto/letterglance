## Why

Settings explains too much, all the time. The Assist card alone repeats the same disclosure twice once Assist is on: a paragraph about what Summarize and Suggest send, then a longer one under "Explain what needs me", then "Turning this on is your consent". Below the cards, a privacy paragraph says again where mail goes. In Chinese the Assist card is about 13 lines of grey text around three controls. People read this once, when they decide; after that it is clutter between them and the switch they came for.

The text still matters. Consent has to be on screen at the moment the user agrees (Chrome Web Store user-data policy: prominent disclosure and affirmative consent), and people should be able to look it up later.

## What Changes

- **Consent is asked in a sheet, at the moment it is given.** "Turn on" in the Assist setup card, "Agree and turn on" after a consent update, and the "Explain what needs me" switch open a confirmation sheet (the same bottom sheet as Keyboard shortcuts) with the full text: what is sent, to which provider, when, and how the key is kept. The feature turns on only from the sheet's primary button; closing the sheet or pressing Esc leaves it off. The consent text and its version stay as they are.
- **An "About your data" sheet holds the rest.** One place that says what Letterglance reads, where mail goes, what is stored and where, and what each Assist feature sends. Opened from a "What's sent" link in the Assist card and an "About your data" row at the end of Settings, next to the credits.
- **The Assist card keeps only what helps a choice.** Provider and key, summary language, the "Explain what needs me" switch (each with an info icon), "What's sent", and Remove. The two consent paragraphs leave the card.
- **Help text moves behind info icons (user's choice).** The grey lines under controls (for example "Scales text and controls. You can also press + or − anywhere in Letterglance.") move into a small info icon at the right of the control's label, shown on hover or keyboard focus. What stays on the card: errors and warnings, the setup card's key advice (it holds a link), and the login screen's note. The "Mark as read when I open a preview" detail goes (it repeats the label), and the privacy paragraph at the end of Settings moves to the About sheet.
- **AGENTS.md gains one design decision (approved):** "Settings shows controls, not explanations. Help for a control lives behind an info icon at the right of its label, shown on hover or keyboard focus; only errors, warnings and advice with a link stay on the card. Disclosures are shown in full where consent is given (a confirmation sheet), and kept afterwards in the About your data sheet, not repeated in cards."

## Capabilities

### New Capabilities
- `disclosures`: the consent sheet, the About your data sheet, and help behind info icons in Settings.

### Modified Capabilities
- `ai-assist`: consent is given in a confirmation sheet that shows the full text; the card no longer repeats it.

## Impact

- New: `src/popup/Sheet.tsx` (the shared sheet), `src/popup/DataSheets.tsx` (consent and About your data sheets), `src/popup/about.ts` (the About text, testable), keys in `src/i18n/en.ts` and `zh-Hans.ts`.
- Changed: `src/popup/AssistSettings.tsx` (setup and saved cards), `src/popup/Settings.tsx` (info icons, About row, privacy paragraph removed), `src/popup/AdvancedSettings.tsx` (info icons), `src/popup/Overlays.tsx` (Shortcuts on the shared sheet), `src/popup/popup.css` (sheet body text, info tips, About row), `src/popup/ui.tsx` (`InfoTip`, `FieldLabel`).
- Unchanged: what is sent, when, and to whom; `CONSENT_VERSION`; the setup flow's permission request (still from the click that confirms, so Chrome sees a user gesture); the login screen.
- `store/listing.md`: the Privacy practices answers mention where the disclosure is shown.
- Builds on `add-interface-languages` (committed) and the Advanced section from `add-send-delay-and-summary-options`.

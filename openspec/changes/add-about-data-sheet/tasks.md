## 0. Before starting

- [x] 0.1 The user approves the proposal and the AGENTS.md wording

## 1. Sheet

- [x] 1.1 `Sheet` component (title, body, actions; scrim, `role="dialog"`, focus in on open and back on close, Esc and scrim close), generalised from `Shortcuts`
- [x] 1.2 `Shortcuts` uses it, unchanged in behaviour

## 2. Consent sheet

- [x] 2.1 Setup card: primary button "Turn on" opens the sheet; the sheet's "Agree and turn on" runs `assist.setup` from its click (host permission requested before any await)
- [x] 2.2 Checking and errors show inside the sheet; Cancel, Esc or scrim leave Assist off and keep the typed key
- [x] 2.3 Saved card after a consent update: "Agree and turn on" opens the sheet
- [x] 2.4 "Explain what needs me": turning on opens the sheet and the switch stays off until confirmed; turning off needs no sheet
- [x] 2.5 Checked in the prototype rather than a unit test (the popup has no component tests): Esc and Cancel leave Assist and Explain off with the key kept, Settings stays open, Explain turns off without a sheet

## 3. About your data sheet

- [x] 3.1 Sections as in `design.md`, reading the current provider and Explain state
- [x] 3.2 "What's sent" link in the Assist card; "About your data" row above the credits; privacy paragraph removed
- [x] 3.3 Policy link behind a constant, hidden while the hosted URL is unknown
- [x] 3.4 Unit test: the text names each provider and the `MAX_ASKS` limit

## 4. Shorter Settings

- [x] 4.1 `InfoTip` and `FieldLabel` in `ui.tsx` (hover and focus, `aria-describedby`, Esc hides, plain text only)
- [x] 4.2 Apply the table in `design.md` to `Settings.tsx`, `AssistSettings.tsx`, `AdvancedSettings.tsx`
- [x] 4.3 English and Chinese dictionaries; remove keys no longer used; budgets for the new link and row
- [x] 4.4 Tooltips stay inside the popup at every size, in English, Chinese and Pseudo (switch-row tips span their row, since their icon sits near the left edge)

## 5. Checks

- [x] 5.1 Prototype: each sheet at Small to Extra large, in English, Chinese and Pseudo; nothing over 600 px; keyboard only (Tab, Enter, Esc)
- [x] 5.2 Record the decision in `AGENTS.md`; update the Privacy practices answers in `store/listing.md`
- [x] 5.3 `npm test`, `npm run build`, `npm run test:sites` pass

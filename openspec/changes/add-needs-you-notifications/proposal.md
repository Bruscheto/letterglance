## Why

The glance answers "does anything need me?" when the popup is open, and the "Needs you" badge answers it on the toolbar. Notifications still answer a different question: "From people" fires for every direct or group message from a person, including strangers and threads the user never takes part in. A notification is the loudest thing Letterglance does, so it should follow the same rule as the quietest one: only interrupt when something needs the user.

## What Changes

- **A "Needs you" notification setting.** The Notifications card's "Notify me about" choices become "Needs you", "All mail", "From people" and "Off". With "Needs you", a notification fires only for a new message that the glance rule (`needsYou`) says needs the user, with the same per-sender choices ("Always show", "Doesn't need me") the badge uses.
- **The chime follows the same filter.** The open popup chimes only for new mail that passes the setting, so in "Needs you" mode a newsletter arriving while the popup is open makes no sound.
- **Once per message.** The worker and the popup decide with the same glance context, and the existing chime dedupe still covers both, so a message never chimes or notifies twice.
- **Quiet hours and each account's Notify switch still apply first.**
- **Default.** "Needs you" becomes the default for new installs, matching the badge (user's choice, Dec 2026). A user who already saved a choice keeps it.

## Capabilities

### Modified Capabilities
- `glance` (from `add-glance`, not yet archived): adds "Notifications follow the glance".

## Impact

- `src/shared/types.ts`: `NotifyMode` gains `"needs"`.
- `src/shared/model.ts`: default `"needs"`; unknown stored values fall back to the default.
- `src/shared/glance.ts`: one shared `shouldNotify(message, mode, context)` used by the worker and the popup.
- `src/extension/checker.ts`: `AccountCheck` carries the account's glance context; `notifyArrivals` filters with it.
- `src/popup/Popup.tsx`: the arrival effect filters with `mail.glance` and waits for a sender's history before deciding.
- `src/popup/Settings.tsx`: the new choice and its one-line explanation.
- Tests: `tests/background.test.mjs`, `tests/unit/glance.test.ts`. README and `store/listing.md` mention the new choice.
- Nothing new is stored. Glance state stays in `chrome.storage.session`; no AI provider is called.

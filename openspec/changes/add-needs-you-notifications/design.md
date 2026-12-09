## Context

`add-glance` built `needsYou(message, context)` in `src/shared/glance.ts`, a `GlanceContext` per account (own addresses, sent and starred lookups, sender choices) and a "Needs you" badge mode. It listed needs-you notifications as a non-goal for a later change; this is that change. Today the worker's `notifyArrivals` and the popup's arrival effect filter only on `isAutomated`.

## Goals / Non-Goals

**Goals**
- One rule decides the badge, the verdict, notifications and the chime.
- A message notifies and chimes at most once, whoever notices it first.
- A failed sender lookup never silently drops mail that may need the user.

**Non-Goals**
- Notification text from Assist ("what it asks"). The worker never calls a provider.
- Daily digests or batching.
- A separate per-account notify mode. The per-account switch stays on/off.

## Decisions

**One shared filter.** `shouldNotify(message, mode, context)` in `src/shared/glance.ts`:
- `"all"`: true.
- `"people"`: not automated (unchanged behavior).
- `"needs"`: `needsYou(message, context).needs`; while the sender's history is not settled (a lookup failed), fall back to `isDirectFromPerson`, so a network hiccup errs toward notifying direct mail from a person rather than hiding it. A later check cannot notify it, because by then the message is already known.
- `"off"` is handled before the filter, with quiet hours and the account switch.

**Worker.** `checkAccount` already computes the context for the badge (`glanceFor`, which refreshes lookups for every listed message, so new senders are settled before notifying). `AccountCheck` keeps that context and `notifyArrivals` passes it to `shouldNotify`. The "N new messages" summary counts only filtered mail.

**Popup.** The popup's lookups may finish after the message appears. In "needs" mode, an arrival whose sender is not settled waits in a ref; each time `mail.glance` changes, waiting ids that are now settled either chime (needs you) or are dropped. Ids that never settle are left to the worker, which notifies with the fallback above. The worker's `chimeFor` dedupe still makes popup and worker chime once.

**Seen state.** A needs-you message the user already saw in the open popup still gets its notification (silent, because the chime already played), as "From people" does today. The notification is the record that lives outside the popup.

**Default.** `"needs"` for new installs, matching the badge default (user's choice). `withSettingsDefaults` already keeps a saved choice, so existing users are not switched.

## Risks / Trade-offs

- **Missed mail from a new person.** A first-time sender who is not marked important does not notify in "Needs you". This is the point of the mode; the detail line says so, and "Always show <name>" fixes a sender for good.
- **Fallback noise.** When lookups fail, strangers writing directly may notify. Rare, and the safer error.

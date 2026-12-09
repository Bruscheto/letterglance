## 1. Rule

- [x] 1.1 `src/shared/types.ts`: `NotifyMode` gains `"needs"`
- [x] 1.2 `src/shared/model.ts`: default `"needs"` (user's choice); unknown stored `notify` values fall back to the default
- [x] 1.3 `src/shared/glance.ts`: `shouldNotify(message, mode, context)` with the unsettled fallback

## 2. Worker

- [x] 2.1 `src/extension/checker.ts`: keep the glance context on `AccountCheck`; `notifyArrivals` filters with `shouldNotify`

## 3. Popup

- [x] 3.1 `src/popup/useArrivalChime.ts` (from `Popup.tsx`): the arrival effect filters with `shouldNotify` and `mail.glance`; unsettled arrivals wait for their lookup
- [x] 3.2 `src/popup/Settings.tsx`: "Needs you" first in "Notify me about", with one detail line

## 4. Docs

- [x] 4.1 README and `store/listing.md`: the new choice

## 5. Verification

- [x] 5.1 Unit tests for `shouldNotify`: each mode, overrides, the unsettled fallback
- [x] 5.2 `tests/background.test.mjs`: needs-you mail notifies, other direct mail does not, quiet hours still hold it back
- [x] 5.3 `npm test`, `npm run build`
- [x] 5.4 Prototype: the option shows in Settings; a needs-you arrival chimes, a newsletter does not

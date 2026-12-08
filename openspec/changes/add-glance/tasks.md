## 0. Before starting

- [x] 0.1 Archive `add-ai-assist` so the `ai-assist` deltas here apply to a real spec
- [ ] 0.2 Check whether `users.settings.sendAs.list` works with the current `gmail.modify` scope; if not, use only the primary address for the direct-to-you rule (the fallback to the primary address is built; confirm with a real account)

## 1. Rules

- [x] 1.1 `src/gmail/client.ts`: add `To` and `List-Id` to `METADATA_HEADERS`; carry recipients, bulk (list or Gmail category) and `IMPORTANT` on the loaded message (`Cc` is not needed: not in `To` already means it can wait)
- [x] 1.2 `src/shared/glance.ts`: `needsYou(message, context)` returning `{ needs, reason }`, plus verdict, others and reason copy
- [x] 1.3 Correspondent lookup: one id-only `in:sent to:` call per new sender that passes the other rules, cached in `chrome.storage.session` per account
- [x] 1.4 Starred-sender lookup (`from:<address> is:starred`, id-only) only when the Sent lookup finds nothing, same session cache
- [x] 1.5 Bump `CACHE_VERSION` so old snapshots without the new fields are dropped

## 2. Inbox

- [x] 2.1 Verdict line under the sorting bar, scoped to the account tab
- [x] 2.2 Needs-you rows with their reason line in `MessageList.tsx`
- [x] 2.3 Others row: folded by default, opens in place, keyboard reachable, folded again on each open
- [x] 2.4 Instant paint: the existing boot paint carries the verdict; `startup.ts` reads the glance caches so the first frame matches
- [x] 2.5 Check that no part of the glance marks, archives or labels mail

## 3. Badge

- [x] 3.1 `BadgeMode` gains `"needs"`, the new default; Settings shows it as "Needs you"
- [x] 3.2 Seen ids in `chrome.storage.session` under `lg:glanced`, recorded when needs-you rows render, pruned to unread mail on each check
- [x] 3.3 `checker.ts`, `useGmailMail.ts` and the prototype compute the badge with the shared rules

## 3b. Sender feedback

- [x] 3b.1 Gmail labels "Letterglance/Always show" and "Letterglance/Doesn't need me": find or create (hidden), list labelled ids, read their `From`, cache in `chrome.storage.session` under `lg:glance:<accountId>`
- [x] 3b.2 `needsYou` reads the sender choices before the rules
- [x] 3b.3 Row "…" menu actions "Doesn't need me" and "Always show <first name>" add the label (and remove the other from that sender), with footer confirmation and Undo
- [x] 3b.4 "Adjusted senders" list with Remove in each account card in Settings

## 4. Assist: Explain what needs me

- [x] 4.1 `Assistant.explainAsks(messages)` with a structured-output schema and validator (one line per number, at most 120 characters), in Anthropic, OpenAI and mock providers
- [x] 4.2 Assist card switch with its own consent text (`CONSENT_VERSION` unchanged, see design)
- [x] 4.3 On popup open, request at most the 5 newest uncached needs-you messages; cache in `chrome.storage.session` under `lg:asks`; clear on Remove key or switching off
- [x] 4.4 Rows show the ask in place of the snippet; invalid output keeps the snippet silently

## 5. Disclosures

- [x] 5.1 `privacy.html`: the new Assist request, what it sends and when; correspondent and starred lookups stay between the browser and Gmail; sender choices are saved as hidden Gmail labels in the user's own account, and how to remove them
- [x] 5.2 `store/listing.md`: description leads with the glance; data disclosures and demo steps for "Explain what needs me"
- [x] 5.3 README: a short section on how "needs you" is decided

## 6. Verification

- [x] 6.1 Unit tests for `needsYou` covering the scenarios in `specs/glance/spec.md` (overrides first, implicit signals never demote), and for the verdict copy and reason order
- [x] 6.2 Extension test: the worker computes the "needs" badge, reads label choices, keeps nothing on disk and never calls a provider host
- [ ] 6.3 Unit tests: `explainAsks` validator and an empty list sending nothing are covered; the 5-message cap, cache hits and clearing on Remove key live in the `useAssist` hook and were checked only in the web preview
- [x] 6.4 `npm test`, `npm run build`, `npm run test:sites`
- [x] 6.5 Web preview with mock mail: nothing needs you, some need you, the others row opened and folded, Always show with Undo, Settings list, light and dark, and all four popup sizes within 600px

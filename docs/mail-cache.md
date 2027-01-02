# Mail identity and caching

## Follow a message

Gmail requests, inbox snapshots and starred snapshots carry the provider’s message ID and an account ID. Two accounts can have a message with the same ID. At the popup boundary, [useGmailMail](../src/gmail/useGmailMail.ts) converts that pair to a single account-scoped ID. Selection, body lookup, stars, Undo and glance state use that ID.

Use the helpers in [messageKey.ts](../src/shared/messageKey.ts). Call `messageKey(message)` on a raw Gmail message or `knownKey(accountId, id)` on its fields. A decorated popup message already has a scoped ID. Use `gmailId(key)` when a provider call needs the original ID and keep the account ID alongside it. Avoid parsing keys in UI code.

New snooze records and alarms use scoped keys. Older alarms still contain a bare Gmail ID. [The store](../src/shared/store.ts) checks the owner of a legacy snooze, and [the worker](../src/extension/checker.ts) looks up the original ID in that account when it wakes.

## Opening and refreshing

1. [boot.js](../public/boot.js) applies saved dimensions and background color. When available, it shows the previous inbox from session storage until React mounts.
2. [startup.ts](../src/gmail/startup.ts) reads shared state, bodies, starred mail and seen IDs. Once it knows the accounts, it reads each inbox and its sender cache in parallel.
3. [useInboxes](../src/gmail/useInboxes.ts) can show snapshots younger than 24 hours. On first open it skips a refresh for snapshots younger than 45 seconds, one background check and its requests. While a refresh runs, a verdict from mail less than five minutes old stays on screen; the footer says Gmail is being checked. A refresh lists message IDs and only loads messages it has not seen. Stars can change in Gmail, so it also lists which unread messages are starred. The initial Gmail page requests ten unread messages per account. Loading older mail increases that account’s limit.
4. With "Let Assist judge what needs me" on, the popup reads earlier judgements before its first frame and asks only about messages without one. [The worker](../src/extension/judging.ts) sends the request and keeps the answer in session memory, so closing the popup early does not send the same mail again. Nothing, a retry included, is sent once the popup has closed.
5. Refresh and pagination share a request token per account in the popup. A superseded response cannot replace a newer page. The background worker queues another check if a check is already running.

## Storage lifetime

| Lifetime | Data and limits |
| --- | --- |
| Open popup | [Remote lists](../src/gmail/useRemoteList.ts) retain up to 12 query results per list, evicting the least recently used first. Search answers are fresh for two minutes and Starred for one minute. Account membership changes invalidate the lists. |
| In-flight body request | [Mail actions](../src/gmail/useMailActions.ts) share a promise for concurrent reads of one message. Completion or failure releases the promise. The body cache is separate. |
| Browser session | Inbox and starred snapshots, body text, account signatures, sender lookups, seen IDs, the previous inbox view, account-picker grants, pending reply metadata and optional Assist explanations. The popup may prefetch adjacent bodies. Saving a body also drops bodies outside the current lists. |
| Across restarts | Account configuration, settings, newest arrival times and snooze metadata in extension storage. A reply waiting to be sent leaves a [mark](../src/shared/outbox.ts) with its account only. Popup local storage holds only the frame size and background. Optional Assist credentials use [encrypted storage](../src/ai/store.ts) and a [non-extractable key](../src/ai/vault.ts) in IndexedDB. |
| Gmail | Mail, sender-choice labels and reply drafts remain in the connected Gmail account. |

Removing an account clears its inbox, body and starred cache entries, signature, sender lookups and account-picker grant where applicable. A late body response cannot repopulate the removed entry. Disconnecting an account does not revoke Google authorization or delete Gmail labels. Snooze records, delayed sends and optional Assist explanations have their own lifetimes. Do not rely on disconnecting to cancel a pending send.

## Regression checks

- [Hook tests](../tests/unit/mailCache.test.ts) control completion order, exercise eviction and check that Gmail receives bare IDs.
- [Worker tests](../tests/background.test.mjs) cover duplicate IDs, legacy alarms, badge isolation and removal during a check.
- [Popup test](../tests/popup.browser.mjs) opens both bodies with the same provider ID and checks that removing one account preserves the other account’s cache.
- [Judging test](../tests/judging.browser.mjs) counts what opening the popup asks Gmail and the AI provider for, including after closing it before the answer.

See [verification commands](../README.md#verify-changes). Keep fixtures synthetic and use a temporary browser profile.

## Why
A user thought background checks did not run: mail seemed to arrive only when the popup opened. Run in Chromium without opening the popup, checks and notifications did work every minute. But nothing showed it, and one case was silent: when an account's sign-in ran out and Google would not renew it, the worker failed every minute and told nobody.

## What Changes
- Mail is checked every 30 seconds instead of every minute, the shortest alarm Chrome allows. The interval stays fixed.
- After about three minutes of failed checks in a row, a notification says the account is signed out. Choosing it opens sign-in. It appears once, until the account works again, and follows the notification setting, the account's switch and quiet hours.
- Settings, Notifications shows when mail was last checked in the background and has a button that sends a test notification.
- An account that stays signed out is then tried every five minutes, or at once when the user signs in again.
- A notification waits at most 1.5 seconds for its sound.

## Cost
Measured in plain Chromium for five minutes, three accounts, a local fake Gmail, popup closed:

| | CPU per minute, whole browser | Extension process | Gmail requests per minute |
| --- | --- | --- | --- |
| No accounts | 0.43 s | about 74 MB, half the time | 0 |
| Every minute | 0.45 s | about 74 MB, half the time | 6 |
| Every 30 seconds | 0.47 s | about 74 MB, all the time | 13 |

Requests cost 6 quota units per account and check, so about 12 a minute against Gmail's limit of 6,000 per user. The real cost is memory: Chrome stops an idle worker after 30 seconds, so at this interval it stays loaded. A changing interval would save only that, and would make mail late exactly when the user is away from the keyboard, so there is none. Google's push notifications were ruled out because they need a server.

## Impact
`src/extension/health.ts` (new), the worker, Settings, strings in both languages. The check time and failure counts stay in session memory.

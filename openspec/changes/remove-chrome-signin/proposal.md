## Why
Letterglance has two ways to sign in: Google's account picker, which every new user gets, and the account signed in to Chrome, which only early versions offered. The second needs its own OAuth client, and Google's verification asks for a demo of every client in the project. It is also a separate code path for tokens, errors and reconnecting that no new user reaches.

## What Changes
- Every account signs in through the account picker and the Web application OAuth client.
- An account connected through Chrome becomes an ordinary account on the first start after the update. Its name, color, order, badge and notification choices, newest arrival time and snoozes are kept. If the same address was also added through the picker, the two become one.
- The Chrome sign-in page, its strings, `oauth2` in the manifest and the Chrome Extension client ID in the build settings are removed.

## Impact
`src/gmail`, `src/shared/store.ts`, the worker start, the sign-in pages, build scripts, README and store notes. Built as 0.2.1, first published in 0.3.0. No new permission, scope or stored data. If Google can't renew a moved account silently, the popup asks the user to reconnect it. Delete the Chrome Extension OAuth client only after 0.3.0 is live and installed copies have updated.

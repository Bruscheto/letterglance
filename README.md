# Letterglance

A quiet Gmail toolbar popup. Glance at unread mail from every account in one list, filter by account, peek at a message without opening Gmail, and clear it with Done, Archive or Snooze (all undoable, all keyboard-driven). Switch between Inbox, People (no automated mail) and Starred, search every account with `/`, select several messages with `X`, reply from the message view with a short undo window, and snooze to any date. Quiet hours hold back notifications, and Alt+Shift+G (Option+Shift+G on a Mac) opens the popup from any tab. The web preview wraps the popup in a mock browser with a state switcher (first run, loading, caught up, needs sign-in, offline) and uses local sample mail that resets on refresh.

## Run locally

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite.

## Try the toolbar popup in Chrome

Run `npm run build`. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `dist`. Pin Letterglance and click its toolbar button. Copy the extension ID from Chrome. Enable the Gmail API for your Google Cloud project and register an OAuth client of type **Chrome Extension** using that extension ID as the Item ID. For an external app in testing, add your address as a test user. Configure the `https://www.googleapis.com/auth/gmail.modify` scope for mark-as-read and Undo.

Create `oauth.local.json` in the repo root with your public client ID:

```json
{ "clientId": "YOUR-CLIENT-ID.apps.googleusercontent.com" }
```

Rebuild, click **Reload** on the extension card, and choose **Connect Gmail** in the toolbar popup. In the Letterglance sign-in tab, click **Continue with Google**. Reopen the popup after sign-in completes. The toolbar reads the active Chrome identity's inbox, displays the latest ten unread messages, and writes read/undo changes to Gmail. The web preview still uses sample mail. Chrome manages the OAuth token.

## Background checks

A background service worker (`src/extension/background.ts`) checks every connected account once a minute, keeps the toolbar badge current and sends notifications for new mail, following the popup's Notifications setting and each account's **Notify me** switch. Nothing counts as new on an account's first check, so installing does not flood notifications. Snoozed mail stays unread in Gmail; Letterglance hides it and an alarm brings it back with a reminder. Counts come from the `INBOX` label, so the badge keeps working even if only the `gmail.labels` scope is granted. The popup, the worker and the sign-in pages share accounts, settings, snoozes and sign-in progress through `chrome.storage.local` (`src/shared/store.ts`), the single source of truth; nothing is kept in the popup's `localStorage`, and older installs are migrated the first time the popup opens.

## Project layout

The code is TypeScript (`npm run typecheck`, strict). Both data sources produce the same `MailSource` (`src/shared/types.ts`), so the popup cannot tell sample mail from Gmail.

| Folder | What lives there |
| --- | --- |
| `src/popup/` | The popup UI. `Popup.tsx` renders; `useInboxNavigation.ts` and `useInboxShortcuts.ts` hold view state and keys. |
| `src/gmail/` | Gmail for the extension: REST client, sign-in and token renewal, email body parsing, and the `useGmailMail` hook. |
| `src/extension/` | The background worker: checks, badge, notifications, snooze wake-ups. |
| `src/shared/` | Types, settings and snooze rules, time formatting, badge math and the shared store. Used everywhere. |
| `src/pages/` | The sign-in and add-account pages Chrome opens in a tab. |
| `src/mock/` | Sample mail and the prototype's reducer. Loaded only by the web preview. |

## Verify

```sh
npm run build
npm test
```

`npm test` runs the type check and every test suite. `npm run test:unit` covers the pure logic (account list rules and migration, snooze times, popup sizes, email body parsing, the prototype reducer). `npm run test:extension` runs the background worker against a fake Chrome and Gmail (badge, notifications, snooze, labels-only access, token renewal). `npm run test:sites` covers static asset serving, routing and build packaging.

## Publishing to the Chrome Web Store

`npm run package:store` builds `dist/letterglance-<version>.zip` with only the extension's files (no web prototype, no Sites worker) and refuses to package if anything else slips in. It needs `clientId` and `webClientId` in `oauth.local.json`, registered for the store's extension ID. Add the store's public key as `key` there too: the unpacked build (`npm run build`) then gets the same extension ID, so one set of OAuth clients works locally and in the store. `store/listing.md` has the listing copy, permission justifications, data disclosures and the Gmail scope justification for Google's OAuth verification. The privacy policy is `privacy.html`, served by the web build.

Letterglance keeps no message content on disk: summaries and tokens live in `chrome.storage.session` and are cleared when the browser closes.

## Additional Gmail accounts

Use **+** to open Google's account chooser. The developer configures one Web application OAuth client for all additional accounts. Register `https://bhbcllkeojfnamijjalhhlnbjckdeiji.chromiumapp.org/` for this local build and set `webClientId` in `oauth.local.json` alongside `clientId`, then rebuild. End users only select and authorize their account.

The popup caches up to ten message summaries per account locally and uses snapshots less than 24 hours old while refreshing. Tokens for additional accounts last about an hour and are kept only in `chrome.storage.session`, which Chrome clears when the extension reloads or the browser restarts. Letterglance renews them silently (`prompt=none` with the account as `login_hint`) as long as that account is still signed in to Google in this browser, and checks that the renewed token belongs to the same address. Only if Google needs the user (signed out, access revoked) does the account show **Signed out** with a **Sign in again** button. Update the extension with **Reload** on its card: removing and re-adding it erases its saved accounts and settings.

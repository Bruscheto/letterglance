# Letterglance

[Install Letterglance from the Chrome Web Store](https://chromewebstore.google.com/detail/letterglance/eoobaofkejchldbiglegniejoolabdjp)

A quiet Gmail toolbar popup. Glance at unread mail from every account in one list, filter by account, peek at a message without opening Gmail, and clear it with Done, Archive or Snooze (all undoable, all keyboard-driven). Switch between Inbox, People (no automated mail) and Starred, search every account with `/`, select several messages with `X`, reply from the message view with a short undo window, and snooze to any date. Quiet hours hold back notifications, and Alt+Shift+G (Option+Shift+G on a Mac) opens the popup from any tab. The web preview wraps the popup in a mock browser with a state switcher (first run, loading, caught up, needs sign-in, offline) and uses local sample mail that resets on refresh.

## Run locally

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite.

## Load the extension from source in Chrome

Run `npm run build`. Open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose `dist`. Pin Letterglance and click its toolbar button. Copy the extension ID from Chrome. Enable the Gmail API for your Google Cloud project and register an OAuth client of type **Chrome Extension** using that extension ID as the Item ID. For an external app in testing, add your address as a test user. Configure the `https://www.googleapis.com/auth/gmail.modify` scope for mark-as-read and Undo.

Create `oauth.local.json` in the repo root with your public client ID:

```json
{ "clientId": "YOUR-CLIENT-ID.apps.googleusercontent.com" }
```

Rebuild, click **Reload** on the extension card, and choose **Connect Gmail** in the toolbar popup. In the Letterglance sign-in tab, click **Continue with Google**. Reopen the popup after sign-in completes. The toolbar reads the active Chrome identity's inbox, displays the latest ten unread messages, and writes read/undo changes to Gmail. The web preview still uses sample mail. Chrome manages the OAuth token.

## Background checks

A background service worker (`src/extension/background.ts`) checks every connected account once a minute, keeps the toolbar badge current and sends notifications for new mail, following the popup's Notifications setting and each account's **Notify me** switch. Nothing counts as new on an account's first check, so installing does not flood notifications. Snoozed mail stays unread in Gmail; Letterglance hides it and an alarm brings it back with a reminder. Counts come from the `INBOX` label, so the badge keeps working even if only the `gmail.labels` scope is granted. The popup, the worker and the sign-in pages share accounts, settings, snoozes and sign-in progress through `chrome.storage.local` (`src/shared/store.ts`), the single source of truth; nothing is kept in the popup's `localStorage`, and older installs are migrated the first time the popup opens.

## What needs you

The inbox opens with a verdict ("Nothing needs you." or "2 need you."), the messages that need the user first and everything else folded into one "N others can wait" row. The rule is in `src/shared/glance.ts` and uses no AI: unread mail from a person (not automated, no `List-Id` or `List-Unsubscribe`, no Gmail promotions, social, updates or forums category), with one of the account's addresses in `To`, from someone the user has written to or starred before, or marked important by Gmail. `src/gmail/glance.ts` answers "written to" and "starred" with one id-only Gmail search per new sender, cached in `chrome.storage.session`.

Per-sender choices ("Doesn't need me" and "Always show <name>", in each row's "…" menu) are saved as two hidden Gmail labels, `Letterglance/Doesn't need me` and `Letterglance/Always show`, never on disk. Settings lists them per account with Remove; to drop them entirely, delete the labels in Gmail. The default badge mode, "Needs you", counts needs-you mail not yet seen in the popup. Notifications default to "Needs you" too: the worker and the open popup's chime use the same rule (`shouldNotify`), and when a sender lookup fails, direct mail from a person still notifies rather than being dropped.

## Assist (optional AI)

Assist is off by default. In **Settings > Assist**, choose OpenAI or Claude and allow access to that provider in Chrome. If the popup closes, reopen Assist and select the same provider to continue. Pick a model and paste your own API key. Letterglance shows what is sent and checks the key with one tiny request after you agree. After that:

- **Summarize** (`Shift+S` in a message) shows a short summary above the message.
- **Suggest replies** in the reply box offers up to three short replies to start from. Nothing is sent until you send it.
- **Ask** in search (`Cmd/Ctrl+Enter`) turns a sentence into a Gmail query you can edit. Only the typed words are sent.
- **Explain what needs me** (its own switch, off by default) sends the sender, subject and Gmail preview of up to five needs-you messages when the popup opens, and shows one line about what each asks in place of its preview. Lines are cached in `chrome.storage.session` (`lg:asks`), so reopening sends nothing again. `src/ai/explain.ts` also keeps it from repeating itself: unusable answers are not retried this browser session, a rejected key pauses it until the setup changes, and a busy provider pauses it for 10 minutes.

Requests go straight from the popup to `api.openai.com` or `api.anthropic.com` with the user's key; the SDKs load with `import()` only when Assist is used. Nothing is sent in the background. Results stay in popup memory. The key lives in `chrome.storage.local` under `lg:assist` (`src/ai/store.ts`), apart from settings, encrypted with a non-extractable AES-GCM key kept in the extension's IndexedDB (`src/ai/vault.ts`). That keeps it out of plain view in profile files and backups but not away from malware that can read the whole profile, so setup recommends a dedicated key with a spend limit. **Remove key and turn off** deletes it and drops the host permission. The web preview uses a mock assistant (`src/ai/mock.ts`) that accepts any key and makes no requests. Prompts, output checks and the consent text are in `src/ai/prompts.ts`; raising `CONSENT_VERSION` asks every user to agree again.

## Project layout

The code is TypeScript (`npm run typecheck`, strict). Both data sources produce the same `MailSource` (`src/shared/types.ts`), so the popup cannot tell sample mail from Gmail.

| Folder | What lives there |
| --- | --- |
| `src/popup/` | The popup UI. `Popup.tsx` renders; `useInboxNavigation.ts` and `useInboxShortcuts.ts` hold view state and keys. |
| `src/gmail/` | Gmail for the extension: REST client, sign-in and token renewal, email body parsing, and the `useGmailMail` hook. |
| `src/extension/` | The background worker: checks, badge, notifications, snooze wake-ups. |
| `src/ai/` | Assist: prompts and output checks, the OpenAI and Claude providers, the mock, key storage and the `useAssist` hook. |
| `src/shared/` | Types, settings and snooze rules, time formatting, badge math and the shared store. Used everywhere. |
| `src/pages/` | The sign-in and add-account pages Chrome opens in a tab. |
| `src/mock/` | Sample mail and the prototype's reducer. Loaded only by the web preview. |

## Verify

`npm run lint` checks JavaScript and TypeScript with Biome without reformatting files. It runs as part of `npm test`. Hook dependency checks are included. Run `npm run lint:hooks` to check just those dependencies.

```sh
npm run build
npm test
```

`npm test` runs the type check and every test suite. `npm run test:unit` covers the pure logic (account list rules and migration, snooze times, popup sizes, email body parsing, the prototype reducer). `npm run test:extension` runs the background worker against a fake Chrome and Gmail (badge, notifications, snooze, labels-only access, token renewal). `npm run test:sites` covers static asset serving, routing and build packaging.

## Publishing to the Chrome Web Store

`npm run package:store` builds `dist/letterglance-<version>.zip` with only the extension's files (no web prototype, no Sites worker) and refuses to package if anything else slips in. It needs `clientId` and `webClientId` in `oauth.local.json`, registered for the store's extension ID. Add the store's public key as `key` there too: the unpacked build (`npm run build`) then gets the same extension ID, so one set of OAuth clients works locally and in the store. `store/listing.md` has the listing copy, permission justifications, data disclosures and the Gmail scope justification for Google's OAuth verification. The privacy policy is `privacy.html`, served by the web build and published with the demo at https://bruscheto.github.io/letterglance/privacy.html.

Letterglance keeps no message content on disk: summaries and tokens live in `chrome.storage.session` and are cleared when the browser closes.

## Additional Gmail accounts

Use **+** to open Google's account chooser. The developer configures one Web application OAuth client for all additional accounts. Register `https://eoobaofkejchldbiglegniejoolabdjp.chromiumapp.org/` for the store build (for an unpacked build with a different ID, use the ID shown in `chrome://extensions`) and set `webClientId` in `oauth.local.json` alongside `clientId`, then rebuild. End users only select and authorize their account.

The popup caches up to ten message summaries per account locally and uses snapshots less than 24 hours old while refreshing. Tokens for additional accounts last about an hour and are kept only in `chrome.storage.session`, which Chrome clears when the extension reloads or the browser restarts. Letterglance renews them silently (`prompt=none` with the account as `login_hint`) as long as that account is still signed in to Google in this browser, and checks that the renewed token belongs to the same address. Only if Google needs the user (signed out, access revoked) does the account show **Signed out** with a **Sign in again** button. Update the extension with **Reload** on its card: removing and re-adding it erases its saved accounts and settings.

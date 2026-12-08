# Chrome Web Store and Google OAuth submission

Copy for the Chrome Web Store dashboard and the Google Cloud OAuth verification form. Fill in the items marked
**TODO** before submitting. Everything here describes what the code does today; update it if behaviour changes.

## Store listing

**Name:** Letterglance

**Summary** (132 characters max, currently 96):

> See and clear unread mail from all your Gmail accounts from the toolbar, without switching tabs.

**Description:**

> Letterglance puts the unread mail from every Gmail account you use in one quiet list in your toolbar.
>
> - See who wrote, the subject and a short preview at a glance
> - Mark as read, archive or snooze without opening Gmail, and undo if you change your mind
> - Open a message to read it in full, then move straight to the next one
> - Get a notification for new mail from people, with newsletters and receipts kept quiet
> - Keep work, school and personal accounts apart with tabs and colors
> - Reply in a line or two without opening Gmail, with a few seconds to undo
> - Search every account at once, and keep starred mail one tab away
> - Use it from the keyboard: J and K to move, R to mark as read, E to archive, S to snooze, / to search
>
> Your mail goes straight from Google to your browser. Letterglance has no servers, runs no analytics, never
> deletes mail and sends only the replies you write.

**Category:** Productivity (Workflow & Planning)

**Language:** English

**Privacy policy URL:** **TODO** the hosted `privacy.html`, for example `https://<your-domain>/privacy.html`.
It must be on a domain you verify in Google Search Console for the OAuth verification below.

**Homepage URL:** **TODO** (the same site works).

### Images

| Asset | Size | Notes |
| --- | --- | --- |
| Icon | 128×128 | `public/icons/icon-128.png` |
| Screenshots (1–5) | 1280×800 | **TODO** capture from `npm run dev`: inbox, message view, snooze menu, settings, sign-in |
| Small promo tile | 440×280 | **TODO** optional |

## Privacy practices tab

**Single purpose:**

> Letterglance shows unread Gmail messages from the accounts the user connects in the browser toolbar, and lets
> the user read, mark as read, archive and snooze them.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `identity` | Signs the user in to Gmail with Google OAuth, for the Chrome account and for any other Google accounts the user adds. |
| `storage` | Saves the user's connected accounts, settings and snooze times, and keeps unread-mail summaries in memory so the popup opens instantly. |
| `alarms` | Checks for new mail once a minute in the background and brings snoozed messages back at the time the user picked. |
| `notifications` | Tells the user about new mail and snoozed messages coming back, if they turn notifications on. |
| Host `https://gmail.googleapis.com/*` | Calls the Gmail API to read unread messages and to mark them read or archive them when the user asks. |

**Remote code:** No, I am not using remote code. All JavaScript, fonts and images ship in the package.

**Data usage** (check these boxes):

- [x] Personally identifiable information: the email addresses of connected accounts
- [x] Authentication information: Google OAuth access tokens, kept in memory only
- [x] Personal communications: email senders, subjects, previews and message text

**Certifications** (all three are true for this code):

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

## Google OAuth verification (Google Cloud console)

`gmail.modify` is a **restricted** scope, so the OAuth consent screen must pass restricted-scope verification
before anyone outside your test users can sign in. Because Letterglance has no server that stores or transmits
Gmail data, the third-party security assessment should not apply; say so in the submission.

**Scope:** `https://www.googleapis.com/auth/gmail.modify`

**Why this scope** (justification field):

> Letterglance is a Chrome extension that shows the user's unread Gmail messages in the browser toolbar and lets
> them clear them. It reads the sender, subject, preview and, when the user opens a message, the message text,
> to display them. It changes labels only on the user's request: removing UNREAD to mark a message as read,
> removing INBOX to archive it and adding or removing STARRED, plus the reverse for Undo. It sends a message only
> when the user writes a reply in the extension and sends it. gmail.readonly and gmail.metadata cannot change
> labels or send, so they cannot mark mail as read, archive it or reply, which is the extension's core function.
> gmail.modify is the narrowest single scope that allows all of this. Letterglance never deletes mail.

**Data handling** (security questions):

> All Gmail data is processed client-side in the user's browser. Requests go directly from the extension to
> gmail.googleapis.com over HTTPS. The developer operates no servers and never receives, stores or transmits
> Gmail data. Message summaries and tokens are kept in chrome.storage.session (memory) and cleared when the
> browser closes; only account addresses, settings and message ids are stored on disk.

**Demo video** (unlisted YouTube link, **TODO** record):

1. Show the OAuth consent screen with the app name and the Gmail scope.
2. Open the popup: the unread list from the connected account.
3. Mark a message as read, then show it read in Gmail; archive one and show it archived; use Undo.
4. Open a message to show its text being displayed.
5. Show Settings > remove account, and that no data leaves the browser (DevTools network tab: only
   googleapis.com requests).

**Other requirements:** app homepage and privacy policy on a verified domain, the app name and logo on the
consent screen matching the store listing, and the support email diego.zq.chou@gmail.com (the same contact as the privacy policy).

## OAuth clients for the store build

1. Upload `dist/letterglance-<version>.zip` once (it can stay unpublished) to get the store item ID.
2. In Google Cloud, create a **Chrome Extension** OAuth client with that item ID, and add
   `https://<item-id>.chromiumapp.org/` as a redirect URI on the **Web application** client.
3. Put both client IDs in `oauth.local.json`, and the public key from **Package > View public key** as `key`:

   ```json
   { "clientId": "…apps.googleusercontent.com", "webClientId": "…apps.googleusercontent.com", "key": "MIIBIjANBg…" }
   ```

   With the key, `npm run build` produces an unpacked extension with the same ID as the store item, so the same
   OAuth clients work while you test locally. The store package never includes the key.
4. Run `npm run package:store` and upload the new zip.

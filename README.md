# Letterglance

Letterglance is a Chrome toolbar popup for Gmail. It puts unread mail from your accounts in one list and shows which messages may need a reply. Open a preview, reply, mark mail as read, archive, delete or snooze it without switching tabs.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/letterglance/eoobaofkejchldbiglegniejoolabdjp) · [Try the demo](https://letterglance.diegozhou.com/) · [Privacy policy](https://letterglance.diegozhou.com/privacy.html) · [MIT License](LICENSE)

![The Letterglance popup with sample mail: "5 need attention" above unread messages from three Gmail accounts](store/screenshots/1-glance.png)

## Using the popup

Select **Choose a Google account** to connect Gmail. Use **+** to add another account. Switch between Inbox, People and Starred, or select an account tab to narrow the list. Settings lets you rename, reorder and remove accounts. Removing the last account returns you to sign-in.

| Action | Shortcut |
| --- | --- |
| Open the popup | Alt+Shift+G, or Option+Shift+G on macOS |
| Open it in a small window from any app, while Chrome is running | Ctrl+Shift+0, or Cmd+Shift+0 on macOS |
| Move through mail | J / K |
| Open the selected message | Enter |
| Select messages | X |
| Switch lists | V |
| Show all accounts or choose one | 0 / 1–9 |
| Mark as read, archive or snooze | R / E / S |
| Delete (move to Gmail’s Trash) | `#` |
| Star or unstar | `*` |
| Reply in an open message | Shift+R |
| Reply to everyone in an open message | Shift+A |
| Undo | U |
| Search across accounts | / |
| Change popup size | + / − |
| Show keyboard shortcuts | ? |

The small window closes when you press the shortcut again, press Esc in the inbox or switch to something else. It stays open while a reply has text in it or Settings is open. A note above the inbox introduces the shortcut once. To change it, follow the steps under **Settings → General → Open from any app**.

The interface follows the browser language by default. English and Simplified Chinese are available. The summary language in Assist is independent of the interface language.

### What needs you

The verdict at the top of the inbox uses [local rules](src/shared/glance.ts), and Assist’s judgement if you turn that on.

The local rules pick only what they can be sure about:

- A sign-in code, until it expires (30 minutes if the message doesn’t say), or something to confirm or act on, such as a sign-in link. These are found by [their wording](src/shared/cues.ts), in English and Chinese, whoever sent them.
- Direct mail from a person when you’ve written to them, you’ve starred their mail, they’re answering an earlier message, or Gmail marked the message important. Automated mail, bulk mail and automatic replies don’t count here.

They miss a good part of what matters, such as a changed class time or a bill with an unusual subject, so without Assist the verdict says “Nothing clearly needs you.” Expand the remaining messages to see what was set aside.

**Let Assist judge what needs me** (under **Settings → Assist**, off by default, with its own consent) reads the preview of new unread mail while the popup is open. The model only sorts each message into a kind: a person writing to you, something to do, a change of plans, a result you were waiting for, a problem with an account or payment, a confirmation, or anything else. [Code](src/shared/glance.ts) decides that the first five need you. It can add any message, and drop one put forward only by Gmail’s importance mark, or an announcement from an office you once wrote to (Gmail filed it outside Primary, and it isn’t a reply). It can’t drop codes, things to confirm, replies or other mail from people you know. The badge and notifications always use the local rules.

When a message holds a sign-in code, its row offers **Copy** with the code, so you don’t have to open it. The code is [found locally](src/shared/cues.ts). If the preview doesn’t show it, Letterglance reads that message’s text while the popup is open. When more than one number could be the code, it offers none.

Use a message’s **…** menu to choose **Always show** or **Doesn’t need me**. Letterglance records the choice in Gmail using hidden labels. Remove a choice under the account in Settings. The default **Needs you** badge counts qualifying messages you haven’t seen in the popup yet.

### Notifications

The background worker schedules a mail check every 30 seconds, the shortest interval Chrome allows, while Chrome is open, also with the popup closed. **Settings → Notifications** shows when it last ran and can send a test notification. If an account’s sign-in runs out, a notification says so. The first check establishes a baseline for each account. The badge and notification rules apply globally, with separate switches for each account. Quiet hours suppress notifications.

### Spam check

While Chrome is open, the worker looks at unread spam about every 15 minutes for mail that may be for you: from someone you’ve written to, or written by hand about an interview or application ([rules](src/shared/spam.ts)). Matches get their own row under the verdict and don’t change the badge. Each says whether Gmail could confirm the sender, since clubs and small companies with badly set up mail often land in spam. Choose **Not spam** to move a message to the inbox, or open it in Gmail. People you haven’t written to cause at most one notification a day per account. Turn the check off under **Settings → Reading**.

Letterglance can’t keep mail out of spam. Gmail decides that.

### Snooze and replies

Snoozing leaves mail unread in Gmail. Letterglance hides it until the selected time and checks whether it is still unread before reminding you.

A reply goes to the sender. When others got the message too, the reply box offers **Reply all**. It lists everyone who will get the reply, leaves out your own addresses, and the button says how many people it sends to.

Replies have a five-second Undo window by default. Change it under **Settings → Advanced**. During the delay, Gmail holds the reply as a draft and the worker handles sending even if the popup closes. If Chrome closes before sending, the reply stays in Gmail Drafts and Letterglance says so after the restart. The pending send schedule lives only in the browser session. If Gmail’s answer to a send gets lost, the worker looks for the draft, which Gmail deletes on sending, before it says whether the reply went out. Once a reply is sent, the message it answers is marked as read.

When Gmail refuses a change, the popup says what failed, and **Retry** repeats just that change for the mail it failed on.

### Optional Assist

Assist starts off. In **Settings → Assist**, choose OpenAI or Claude, grant access to the provider and enter your own API key. Review the disclosure before confirming. Letterglance makes a small request to check the key. Model choice, summary detail and additional instructions are under **Advanced**.

| Feature | What goes to the provider |
| --- | --- |
| Summarize or suggest replies | Sender, subject and message text with quoted history trimmed, plus any additional instructions |
| Ask in search (Cmd/Ctrl+Enter) | The words you typed and today’s date |
| Let Assist judge what needs me | Sender, subject, preview and arrival date of up to 50 of the newest unread messages across accounts on open, plus new arrivals while the popup is open, and whether each was addressed to you, is a reply or comes from someone you’ve written to, if you enable this separate switch. Recognized sign-in codes are left out, and so is mail in Gmail’s Promotions unless a person sent it straight to you |

If Gmail cannot return the account’s aliases or the current sender exclusions, including when the exclusions span more than 100 labeled messages, automatic judgment pauses for that account. The local rules still work.

Requests go directly from the popup to the selected provider. The background worker never calls Assist. Summaries and reply suggestions last until the popup closes. What Assist judged about new mail is reused during the browser session. **Remove key and turn off** deletes the stored key and releases the provider permission.

## Run the demo locally

Use Node.js 24, the version used in CI, and npm.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. The web preview uses sample mail, resets on refresh and includes a scenario picker for loading, offline and sign-in states. It uses a mock assistant. Use a dummy value if you want to try the key field. No Google project or provider key is needed.

## Load the extension in Chrome

1. Run `npm run build`. In `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select **`dist/`**. Copy the extension ID.
2. Enable the Gmail API for your Google Cloud project and configure the `https://www.googleapis.com/auth/gmail.modify` scope. For an app in testing, add each Gmail address you plan to use as a test user.
3. Create a **Web application** OAuth client with the redirect URI `https://<extension-id>.chromiumapp.org/`, including the trailing slash.
4. Create the ignored file `oauth.local.json` at the repository root using the example below. Use the public client ID only. Keep OAuth client secrets and Assist keys out of this file.
5. Rebuild, click **Reload** on the extension card, then open Letterglance and select **Choose a Google account**. Use **Reload** after subsequent builds to preserve accounts and settings.

```json
{
  "webClientId": "YOUR-WEB-CLIENT-ID.apps.googleusercontent.com"
}
```

Every account signs in through Google’s account picker with this client. If you use the store’s public key, set the optional `key` field before registering the client and verify the resulting ID in Chrome. The build also accepts `GOOGLE_WEB_CLIENT_ID` and `EXTENSION_KEY`. See [build configuration](scripts/extension-config.mjs).

If sign-in fails, check the installed extension ID, the matching redirect URI, the client ID and the test-user list. Rebuild and reload after configuration changes. If the picker still stalls, fully quit and reopen Chrome.

## Verify changes

Build first because the Sites tests inspect generated files. The browser test also uses the production build.

```sh
npm run build
npm test
npx playwright install --no-shell chromium
npm run test:browser
```

Install Chromium once per Playwright browser version. The browser tests run separately from `npm test` and build the standalone demo before testing it. The [check workflow](.github/workflows/check.yml) runs both suites on every pull request, before the [demo](.github/workflows/demo.yml) deploys and before a [release](.github/workflows/release.yml) is packaged. Pages deploys the same `dist/demo/` that passed the browser tests.

| Command | Coverage |
| --- | --- |
| `npm test` | Biome lint, strict TypeScript and the unit, extension and Sites suites |
| `npm run lint` | JavaScript and TypeScript, including React Hook dependencies, without reformatting |
| `npm run lint:hooks` | Hook dependency checks only |
| `npm run test:unit` | Mail parsing, also of [sample mail](tests/mail/README.md) built like real templates, cache lifetime, overlapping loads, settings, translations and other application logic |
| `npm run test:extension` | Worker behavior against simulated Chrome and Gmail APIs |
| `npm run test:sites` | Static assets, routing and Sites build outputs |
| `npm run test:browser` | Chromium checks for the offline popup with synthetic accounts, every sample message on screen, notifications from a local Gmail stand-in, the shared sample inbox and the standalone Pages build under a subpath |

The [popup test](tests/popup.browser.mjs) reports time from page navigation to the React popup appearing in the DOM, first on a fresh open and then as the median of five reopens. It uses ten cached messages. It excludes live Gmail latency and does not measure a full browser restart. Timings are diagnostic and have no pass threshold.

## Code and data

The extension and demo both provide a [MailSource](src/shared/types.ts) to the [popup](src/popup/Popup.tsx). The [entry point](src/main.tsx) loads the appropriate source. The store build excludes the demo.

| Location | Responsibility |
| --- | --- |
| [src/popup](src/popup/) | Views, keyboard navigation, settings and interaction styles |
| [src/gmail](src/gmail/) | Gmail requests, authentication, inbox refresh and message actions |
| [src/extension](src/extension/) | Worker, badge, notifications, alarms and delayed sends |
| [src/shared](src/shared/) | Message identity, storage, settings and mail rules |
| [src/ai](src/ai/) | Consent, provider adapters, prompts and key storage |
| [src/i18n](src/i18n/) | Interface dictionaries and language selection |
| [src/pages](src/pages/) | Sign-in and account picker pages |
| [src/mock](src/mock/) | Sample mail and demo state |

See [mail identity and caching](docs/mail-cache.md) for the account boundary, refresh ordering, cache limits and regression tests.

## Build outputs

| Command | Output |
| --- | --- |
| `npm run build` | Unpacked extension in `dist/` and Sites files in `dist/client/`, `dist/server/` and `dist/.openai/` |
| `npm run build:demo` | Standalone sample-mail demo and privacy page in `dist/demo/` |
| `npm run package:store` | Extension-only archive at `dist/letterglance-<version>.zip`, using the manifest version |

Run the store packaging command last. The default build clears previous outputs under `dist/`. Store packaging requires the OAuth client ID and checks the files before creating the archive. See the [store submission notes](store/listing.md) for configuration and review materials.

To release, set the same version in `public/manifest.json` and `package.json`, merge to `main`, then push the matching tag, such as `v0.3.1`. The [release workflow](.github/workflows/release.yml) runs the checks, builds the store archive with the repository variable `GOOGLE_WEB_CLIENT_ID` and attaches it to a draft GitHub release. Uploading the archive to the Chrome Web Store stays manual.

## Open source

Letterglance is open source under the [MIT License](LICENSE). Each store release is built from this repository with `npm run package:store` and tagged with its version, such as `v0.2.0`, so you can check the code behind the claims in the [privacy policy](privacy.html). The store zip includes the public OAuth client ID, the project license and third-party notices in `THIRD-PARTY.md`. A fork needs its own Google Cloud project and OAuth client: see [Load the extension in Chrome](#load-the-extension-in-chrome).

Bundled third-party files keep their own licenses:

| Files | License |
| --- | --- |
| Atkinson Hyperlegible Next font | [SIL Open Font License 1.1](https://github.com/googlefonts/atkinson-hyperlegible-next) |
| Yaru and Ocean new-mail sounds | CC BY-SA 4.0, see [sound credits](public/sounds/CREDITS.txt) |
| Oxygen new-mail sound | LGPL-3.0-or-later, see [sound credits](public/sounds/CREDITS.txt) |
| npm dependencies, such as React and Phosphor Icons | Each package's own license in `node_modules` |

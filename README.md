# Letterglance

Letterglance is a Chrome toolbar popup for Gmail. It puts unread mail from your accounts in one list and shows which messages may need a reply. Open a preview, reply, mark mail as read, archive it or snooze it without switching tabs.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/letterglance/eoobaofkejchldbiglegniejoolabdjp) · [Try the demo](https://letterglance.diegozhou.com/) · [Privacy policy](https://letterglance.diegozhou.com/privacy.html) · [MIT License](LICENSE)

![The Letterglance popup with sample mail: "4 need you." above unread messages from three Gmail accounts](store/screenshots/1-glance.png)

## Using the popup

Select **Choose a Google account** to connect Gmail. Use **+** to add another account. Switch between Inbox, People and Starred, or select an account tab to narrow the list. Settings lets you rename, reorder and remove accounts. Removing the last account returns you to sign-in.

| Action | Shortcut |
| --- | --- |
| Open the popup | Alt+Shift+G, or Option+Shift+G on macOS |
| Move through mail | J / K |
| Open the selected message | Enter |
| Select messages | X |
| Switch lists | V |
| Show all accounts or choose one | 0 / 1–9 |
| Mark as read, archive or snooze | R / E / S |
| Star or unstar | `*` |
| Reply in an open message | Shift+R |
| Undo | U |
| Search across accounts | / |
| Change popup size | + / − |
| Show keyboard shortcuts | ? |

The interface follows the browser language by default. English and Simplified Chinese are available. The summary language in Assist is independent of the interface language.

### What needs you

The verdict at the top of the inbox uses [local rules](src/shared/glance.ts). For direct mail from a person, any one of three signals qualifies the message. You’ve written to the sender, you’ve starred their mail, or Gmail marked the message important. The rule excludes automated and bulk mail. Expand the remaining messages to see what was set aside.

Use a message’s **…** menu to choose **Always show** or **Doesn’t need me**. Letterglance records the choice in Gmail using hidden labels. Remove a choice under the account in Settings. The default **Needs you** badge counts qualifying messages you haven’t seen in the popup yet.

### Notifications, snooze and replies

The background worker schedules a mail check every minute. The first check establishes a baseline for each account. The badge and notification rules apply globally, with separate switches for each account. Quiet hours suppress notifications.

Snoozing leaves mail unread in Gmail. Letterglance hides it until the selected time and checks whether it is still unread before reminding you.

Replies have a five-second Undo window by default. Change it under **Settings → Advanced**. During the delay, Gmail holds the reply as a draft and the worker handles sending even if the popup closes. If Chrome closes before sending, check Gmail Drafts. The pending send schedule lives only in the browser session.

### Optional Assist

Assist starts off. In **Settings → Assist**, choose OpenAI or Claude, grant access to the provider and enter your own API key. Review the disclosure before confirming. Letterglance makes a small request to check the key. Model choice, summary detail and additional instructions are under **Advanced**.

| Feature | What goes to the provider |
| --- | --- |
| Summarize or suggest replies | Sender, subject and message text with quoted history trimmed, plus any additional instructions |
| Ask in search (Cmd/Ctrl+Enter) | The words you typed |
| Explain what needs me | Sender, subject and preview of up to five qualifying messages when the popup opens, if you enable this separate switch |

Requests go directly from the popup to the selected provider. The background worker never calls Assist. Summaries and reply suggestions last until the popup closes. One-line explanations can be reused during the browser session. **Remove key and turn off** deletes the stored key and releases the provider permission.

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
3. Create a **Chrome Extension** OAuth client for the extension ID and a **Web application** OAuth client for the account picker. Give the web client the redirect URI `https://<extension-id>.chromiumapp.org/`, including the trailing slash.
4. Create the ignored file `oauth.local.json` at the repository root using the example below. Use public client IDs only. Keep OAuth client secrets and Assist keys out of this file.
5. Rebuild, click **Reload** on the extension card, then open Letterglance and select **Choose a Google account**. Use **Reload** after subsequent builds to preserve accounts and settings.

```json
{
  "clientId": "YOUR-EXTENSION-CLIENT-ID.apps.googleusercontent.com",
  "webClientId": "YOUR-WEB-CLIENT-ID.apps.googleusercontent.com"
}
```

The extension client enables the configured popup. The web client powers the account picker, including the first connection. If you use the store’s public key, set the optional `key` field before registering the clients and verify the resulting ID in Chrome. The build also accepts `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_WEB_CLIENT_ID` and `EXTENSION_KEY`. See [build configuration](scripts/extension-config.mjs).

If sign-in fails, check the installed extension ID, the matching redirect URI, both client IDs and the test-user list. Rebuild and reload after configuration changes. If the picker still stalls, fully quit and reopen Chrome.

## Verify changes

Build first because the Sites tests inspect generated files. The browser test also uses the production build.

```sh
npm run build
npm test
npx playwright install --no-shell chromium
npm run test:browser
```

Install Chromium once per Playwright browser version. The browser test runs separately from `npm test`. Both run in the [demo workflow](.github/workflows/demo.yml) before the Pages build.

| Command | Coverage |
| --- | --- |
| `npm test` | Biome lint, strict TypeScript and the unit, extension and Sites suites |
| `npm run lint` | JavaScript and TypeScript, including React Hook dependencies, without reformatting |
| `npm run lint:hooks` | Hook dependency checks only |
| `npm run test:unit` | Mail parsing, cache lifetime, overlapping loads, settings, translations and other application logic |
| `npm run test:extension` | Worker behavior against simulated Chrome and Gmail APIs |
| `npm run test:sites` | Static assets, routing and Sites build outputs |
| `npm run test:browser` | Offline Chromium extension with two synthetic accounts, overlapping message IDs, menus and account removal |

The [browser test](tests/popup.browser.mjs) reports time from page navigation to the React popup appearing in the DOM, first on a fresh open and then as the median of five reopens. It uses ten cached messages. It excludes live Gmail latency and does not measure a full browser restart. Timings are diagnostic and have no pass threshold.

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

Run the store packaging command last. The default build clears previous outputs under `dist/`. Store packaging requires both OAuth client IDs and checks the files before creating the archive. See the [store submission notes](store/listing.md) for configuration and review materials.

## Open source

Letterglance is open source under the [MIT License](LICENSE). Each store release is built from this repository with `npm run package:store` and tagged with its version, such as `v0.2.0`, so you can check the code behind the claims in the [privacy policy](privacy.html). The store zip adds only the OAuth client IDs, which are public in any installed extension. A fork needs its own Google Cloud project and OAuth clients: see [Load the extension in Chrome](#load-the-extension-in-chrome).

Bundled third-party files keep their own licenses:

| Files | License |
| --- | --- |
| Atkinson Hyperlegible Next font | [SIL Open Font License 1.1](https://github.com/googlefonts/atkinson-hyperlegible-next) |
| Yaru and Ocean new-mail sounds | CC BY-SA 4.0, see [sound credits](public/sounds/CREDITS.txt) |
| Oxygen new-mail sound | LGPL-3.0-or-later, see [sound credits](public/sounds/CREDITS.txt) |
| npm dependencies, such as React and Phosphor Icons | Each package's own license in `node_modules` |

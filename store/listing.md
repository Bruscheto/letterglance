# Chrome Web Store and Google OAuth submission

Copy for the Chrome Web Store dashboard and the Google Cloud OAuth verification form. Fill in the items marked
**TODO** before submitting. Everything here describes what the code does today; update it if behaviour changes.

## Update from 0.3.0 to 0.4.0

Use the existing item `eoobaofkejchldbiglegniejoolabdjp`. Upload `letterglance-0.4.0.zip` under **Package**. Replace both long descriptions below and update the single purpose and permission explanations under **Privacy practices**. The previous listing describes explanations for up to five messages. That switch does not enable the new feature. The new switch requires separate consent.

Replace the icon, all five screenshots and both promo tiles with the files listed under “Images” below. Keep the name, localized summaries, category, [homepage](https://letterglance.diegozhou.com/), [support link](https://github.com/Bruscheto/letterglance/issues) and [privacy policy URL](https://letterglance.diegozhou.com/privacy.html). Confirm the live policy includes the corrected description of sender history before submission. No new Chrome permissions or Gmail scopes were added. Chrome 120 is now the minimum. Keep the current distribution settings. The testing setup below is for a new test deployment only.

See Google's guides to [updating an item](https://developer.chrome.com/docs/webstore/update), [localized listings](https://developer.chrome.com/docs/webstore/cws-dashboard-listing), [privacy practices](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [reviewer instructions](https://developer.chrome.com/docs/webstore/cws-dashboard-test-instructions).

## Local release checks

Follow the [verification steps](../README.md#verify-changes) before creating the store archive. The offline Chromium test uses synthetic mail. Separately check the Google account picker, permissions and reply flow with a designated test account before submitting.

Run `npm run package:store` last and use the versioned zip in `dist/`. A subsequent `npm run build` clears that directory. Check the [privacy page](../privacy.html) in the demo build and confirm the published page matches the release before submitting.

## Testing release (up to 100 test users, no Google verification)

Until the OAuth app passes restricted-scope verification, only test users listed in Google Cloud can sign in, and
they see Google's "unverified app" screen once (Advanced, then Go to Letterglance). Expect them to sign in again
about once a week: Google expires grants for apps in Testing after 7 days. No verified domain, demo video or CASA
is needed for this.

In this order:

1. **Chrome Web Store:** register a developer account (one-time US$5, 2-step verification on).
2. Open the existing [Letterglance listing](https://chromewebstore.google.com/detail/letterglance/eoobaofkejchldbiglegniejoolabdjp) in the developer dashboard using item ID `eoobaofkejchldbiglegniejoolabdjp`. Copy the public key from **Package > View public key**.
3. **Google Cloud:** create a project (or reuse one), then **APIs & Services > Library > Gmail API > Enable**.
4. **Google Cloud, Google Auth Platform > Branding:** App name `Letterglance`; User support email: yours;
   Developer contact email: yours. Leave the logo, homepage, privacy and terms links and authorized domains empty
   (a logo would require brand verification).
5. **Google Auth Platform > Audience:** User type **External**; Publishing status stays **Testing** (never click
   Publish app); **Test users**: add every Gmail address that will be connected, including each extra account a
   tester adds.
6. **Google Auth Platform > Data access:** Add scope `https://www.googleapis.com/auth/gmail.modify`.
7. **Google Auth Platform > Clients:**
   Create client, type **Web application**, name `Letterglance account picker`, Authorized redirect URIs:
   `https://eoobaofkejchldbiglegniejoolabdjp.chromiumapp.org/` (with the trailing slash).
8. **Locally:** put the client ID and the key in `oauth.local.json`
   (`{ "webClientId": "<Web client ID>", "key": "<public key>" }`), run
   `npm run package:store`, and upload the new zip to the same item (**Package > Upload new package**).
9. **Chrome Web Store, Store listing:** the fields in "Store listing" below, plus at least one 1280×800 screenshot.
10. **Chrome Web Store, Privacy practices:** the fields in "Privacy practices tab" below. The privacy policy URL is
    https://letterglance.diegozhou.com/privacy.html (published with the demo after the checks and deployment succeed).
11. **Chrome Web Store, Distribution:** Visibility **Private** and add the testers under **Account > Trusted testers**
    (or **Unlisted** to share a link: anyone can install, only test users can sign in). Regions: all.
12. Submit for review (usually a few days). Tell testers about the unverified-app screen and the weekly sign-in.

## Store listing

**Name:** Letterglance

**Summary** (132 characters max, currently 90):

> Know at a glance if any of your Gmail accounts needs you, and reply without opening Gmail.

**Description:**

```text
Click the Letterglance icon to see which unread emails may need you across all your Gmail accounts. If the first line says “2 need you,” those two messages are at the top. Read them and reply without leaving your tab. Expand the rest whenever you like.

What goes to the top?

Letterglance looks for recent sign-in codes, requests to confirm something, and direct messages from people you’ve emailed or whose messages you’ve starred. It also looks for replies and uses Gmail’s importance mark. These rules run in your browser and can miss things. Choose “Always show” or “Doesn’t need me” to adjust a sender.

While Chrome is open, Letterglance schedules a check about every 30 seconds. You can choose what counts toward the badge, which accounts can notify you and when to keep quiet. The badge and notifications always use local rules.

An interview invitation can land in spam. The optional spam check flags mail that may be for you and leaves it where it is until you choose “Not spam.”

What you can do from the toolbar

- Read, reply and undo a send during the delay you choose.
- Mark mail as read, archive it, delete it, star it or snooze it for later.
- Search across accounts and use keyboard shortcuts to move through mail.

Who can see your mail?

Letterglance connects directly to Gmail. There’s no Letterglance server or analytics. You can inspect the code at https://github.com/Bruscheto/letterglance

Optional AI help

Assist is off by default. It uses your own OpenAI or Anthropic (Claude) API key. Provider charges may apply. When you ask for a summary or reply suggestions, your provider receives the sender, subject, message text and any additional instructions. Ask in search sends your search text and today’s date.

“Let Assist judge what needs me” has its own consent step. It can flag a change of plans or an application result and tell you in one line what the email asks. When you open the popup, it checks up to 50 of the newest unread emails across all accounts, plus new arrivals while open. Your provider receives the sender, subject, preview, arrival date and whether the email was addressed to you, is a reply or comes from someone you’ve written to. This feature skips recognized sign-in codes and most Promotions. It sends no full message bodies and never runs in the background.

Available in English and Simplified Chinese. Requires Chrome 120 or later.
```

### Simplified Chinese listing (zh_CN)

The name and summary come from `_locales/zh_CN/messages.json` (the name stays "Letterglance"); enter the
description in the dashboard under Chinese (China).

**Summary:**

> 看一眼就知道哪个 Gmail 账号有事要你处理，不打开 Gmail 也能回复。

**Description:**

```text
点一下工具栏上的 Letterglance，就能看到几个 Gmail 账号里有哪些未读邮件可能需要你处理。如果第一行写着“2 封需要你处理”，这两封就排在最上面。你可以直接读信、回复，其他邮件想看时再展开。

哪些邮件会排在前面？

Letterglance 会找出近期的登录验证码、需要你确认的事项，以及熟人直接发给你的邮件，比如你给对方写过信，或给对方的邮件加过星标。它也会参考邮件是否为回复、Gmail 是否标为重要。这些规则在浏览器里运行，偶尔也会漏掉邮件。你可以对发件人选择“始终显示”或“不需要我处理”。

Chrome 打开时，Letterglance 大约每 30 秒检查一次新邮件。图标上的数字统计哪些邮件、哪些账号可以发通知、什么时候保持安静，都由你决定。图标计数和通知始终使用本地规则。

面试邀请有时会被误归到垃圾邮件。开启垃圾邮件检查后，Letterglance 会提示你留意可能有用的邮件，只有你选择“不是垃圾邮件”才会把它移回收件箱。

在工具栏里，你可以直接读信、回复，在设定的时间内撤消发送，也可以把邮件标为已读、归档、删除、加星标或延后再看。搜索可以一次查找所有账号的邮件，常用操作也能用键盘完成。

谁能看到我的邮件？

Letterglance 直接连接 Gmail，没有自己的邮件服务器，也不做用户行为分析。源代码公开在 https://github.com/Bruscheto/letterglance

可选的 AI 助手

Assist 默认关闭。开启后使用你自己的 OpenAI 或 Anthropic（Claude）API 密钥，服务商可能收取费用。你要求总结或建议回复时，服务商会收到这封邮件的发件人、主题、正文和你设置的附加说明。在搜索框里选择“询问”时，发送的是搜索词和当天日期。

“让 Assist 判断哪些需要我处理”需要你单独同意。它可以帮你留意日程变动、申请结果等，并用一句话说明邮件要你做什么。打开弹窗时，它最多检查所有账号中最新的 50 封未读邮件，弹窗打开期间也会检查新邮件。服务商会收到发件人、主题、预览、收件日期，以及邮件是否直接发给你、是否为回复、你是否给发件人写过信。这项功能会跳过已识别的验证码和大部分推广邮件，不发送邮件全文，也不会在后台运行。

支持英文和简体中文，需要 Chrome 120 或更高版本。
```

### Release note

0.4.0 · Optional changelog for release communications

> Letterglance now highlights recent sign-in codes, confirmation requests and more replies. With separate consent, Assist can check up to 50 of your newest unread previews across accounts and flag messages that may need you. This is off by default, even if you used one-line explanations before. New mail and snooze reminders are more reliable, the open inbox follows background checks, and the snooze menu stays clear of its button. Requires Chrome 120 or later.

> 现在，登录验证码、需要确认的事项和更多回复会排在前面。经你单独同意，Assist 可以查看来自所有账号的未读邮件预览，最多只看最新的 50 封，帮你判断哪些需要处理。即使以前开启过一句话说明，这项新功能也默认关闭。新邮件和延后提醒更可靠，弹窗打开时会跟随后台检查更新，延后菜单也不再挡住按钮。需要 Chrome 120 或更高版本。

0.3.0 (includes the unpublished 0.2.1 changes)

> - Spam check: Letterglance looks through unread spam for mail that may be for you, such as an interview request from a
>   club or a small company, or a note from someone you've written to. Nothing moves unless you choose Not spam. Turn it off
>   in Settings.
> - New mail is checked every 30 seconds while Chrome is open.
> - Replies from people you've written to now count and notify when Gmail files them under Updates.
> - You're told when an account is signed out and no longer checked. Settings shows the last background check and can send
>   a test notification.
> - Every account now connects through Google's account picker. An account connected with an early version keeps its name,
>   color and snoozed mail, and may ask you to reconnect once.

> - 垃圾邮件检查：Letterglance 会查看未读垃圾邮件，找出可能是给你的邮件，比如社团或小公司发来的面试邮件，或你写过信的人发来的邮件。只有你选择“不是垃圾邮件”，邮件才会移动。可以在设置中关闭。
> - Chrome 打开时，每 30 秒检查一次新邮件。
> - 你写过信的人回复你时，即使 Gmail 把邮件归到“动态”，现在也会提醒。
> - 账号退出登录、无法继续检查时会通知你。设置中可以查看上次后台检查的时间，并发送测试通知。
> - 所有账号现在都通过 Google 的账号选择页面连接。早期版本连接的账号会保留名称、颜色和已延后的邮件，可能需要你重新连接一次。

0.2.0:

> Simpler sign-in and clearer Settings. Connect any Google account from one button, and remove any account,
> including the last. Settings now has one rule for the toolbar badge and one for new mail notifications, and each
> account chooses whether to join in. Turning on Assist is clearer when Chrome asks for access. The popup opens
> faster, and a rare case where an action on one account's message could reach another account is fixed.

> 登录更简单，设置更清楚。用一个按钮连接任意 Google 账号，任何账号都可以移除，包括最后一个。设置里工具栏徽章和新邮件通知各用一条规则，每个账号自己选择是否参与。开启 Assist 时，Chrome 请求访问权限的步骤更清楚。弹出窗口打开得更快，并修复了一个罕见问题：对某个账号邮件的操作可能影响到另一个账号。

**Category:** Productivity (Workflow & Planning)

**Language:** English

**Privacy policy URL:** https://letterglance.diegozhou.com/privacy.html (`privacy.html`, published with the demo by
`.github/workflows/demo.yml` to GitHub Pages under the custom domain; the old `bruscheto.github.io/letterglance`
address redirects there).

**Homepage URL:** https://letterglance.diegozhou.com/ (the demo, which links to the store, the privacy policy and the source code).

### Images

| Asset | Size | Notes |
| --- | --- | --- |
| Icon | 128×128 | `public/icons/icon-128.png`: the mark in the 96×96 safe area with 16px transparent padding (source `store/icon-128.svg`) |
| Screenshots (1–5) | 1280×800 | `store/screenshots/1-glance.png` to `5-accounts.png`, a caption on the left and the popup on the right |
| Small promo tile | 440×280 | `store/promo/small-440x280.png`: the folded paper plane and the name on the sky (24-bit PNG, no alpha) |
| Marquee promo tile | 1400×560 | `store/promo/marquee-1400x560.png`: the 1-glance headline with the inbox popup (24-bit PNG, no alpha) |

## Privacy practices tab

**Single purpose:**

> Letterglance helps users check and handle unread Gmail from the Chrome toolbar. It brings together the accounts they connect, highlights mail that may need attention and lets them read, search, organize and reply. Optional Assist supports these same tasks using the user’s own OpenAI or Anthropic API key. Automatic review of unread previews requires separate consent.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `identity` | Opens Google’s account picker and obtains or renews a Gmail OAuth grant for each account the user connects. |
| `storage` | Saves account settings, notification timestamps, snooze identifiers and times, and which account has a reply waiting to be sent locally. The optional Assist key is encrypted on this device. Gmail access tokens, cached mail, sender lookups, pending send details and Assist’s inbox judgments stay in browser session memory. |
| `alarms` | Schedules Gmail checks about every 30 seconds while Chrome is running, wakes snoozed messages and handles delayed replies after the Undo window. |
| `notifications` | Shows alerts for new mail, snooze reminders, optional spam matches, sign-in problems and replies that could not be sent or that Chrome closed on. Users can also request a test notification. |
| `offscreen` | Plays the selected notification sound in a bundled offscreen document because the extension service worker cannot play audio. |
| Host `https://gmail.googleapis.com/*` | Reads the connected accounts’ inboxes, starred mail, search results, send-as addresses and signatures. Checks sender history and, when enabled, unread spam. At the user’s request it changes Gmail labels, moves messages to Trash, moves messages out of spam, saves sender preferences as hidden labels, creates, sends or cancels reply drafts, and sends an unsubscribe email the user confirmed. Snooze timing is local. |
| Optional host `https://api.openai.com/*` | Requested when the user selects OpenAI in Assist settings. After consent, Letterglance validates the user’s API key and calls api.openai.com directly. Summaries and reply suggestions send the selected message’s sender, subject, text and additional instructions. Ask sends search text and today’s date. With separate consent, Assist checks up to 50 of the newest unread previews across accounts when the popup opens and new arrivals while it stays open. It sends sender, subject, snippet, arrival date and whether the message was addressed to the user, is a reply or comes from someone the user has written to. This check skips recognized sign-in codes and most Promotions. No background AI calls. Turning off Assist removes the permission. |
| Optional host `https://api.anthropic.com/*` | Requested when the user selects Claude in Assist settings. After consent, Letterglance validates the user’s API key and calls api.anthropic.com directly. Summaries and reply suggestions send the selected message’s sender, subject, text and additional instructions. Ask sends search text and today’s date. With separate consent, Assist checks up to 50 of the newest unread previews across accounts when the popup opens and new arrivals while it stays open. It sends sender, subject, snippet, arrival date and whether the message was addressed to the user, is a reply or comes from someone the user has written to. This check skips recognized sign-in codes and most Promotions. No background AI calls. Turning off Assist removes the permission. |

**If the dashboard provides a single Host permission justification field**

> gmail.googleapis.com provides Gmail inboxes, searches, sender history, signatures and optional spam checks. User actions update labels, move mail out of spam and manage reply drafts and sends. api.openai.com and api.anthropic.com are optional. With consent and the user’s own key, the selected provider validates the key, receives the selected sender, subject, message text and instructions for summaries or replies, or search text and today’s date for Ask. Separate consent allows checking up to 50 of the newest unread previews across accounts when the popup opens and new arrivals while it stays open. This sends sender, subject, snippet, arrival date and whether each was addressed to the user, is a reply or comes from someone the user has written to. It skips recognized sign-in codes and most Promotions. The worker never calls AI.

**Disclosure and consent:** before Assist sends anything, and before Let Assist judge what needs me turns on, a confirmation
sheet in the popup shows what is sent, to which provider and when; the feature turns on only from its "Agree and
turn on" button. Settings, About your data repeats it at any time.

**Remote code:** No, I am not using remote code. All JavaScript, fonts and images ship in the package.

**Data usage** (check these boxes):

- [x] Personally identifiable information: the email addresses of connected accounts
- [x] Authentication information: Google OAuth access tokens, kept in memory only, and the user's own AI
  provider API key if they turn on Assist
- [x] Personal communications: email senders, subjects, previews and message text

**Certifications** (confirm that the statements match actual use and transfer practices before submitting)

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

## Test instructions

Use the dedicated reviewer field if applicable. If access is restricted, arrange reviewer access privately. Keep credentials out of public copy and source control.

```text
1. Use Chrome 120 or later. Open Letterglance, choose a Google account with a test Gmail inbox, grant Gmail access, then reopen the popup. The Gmail account should contain sample unread mail.
2. Check the top of the inbox for a recent verification code or a message titled “Confirm your email”. Expand the remaining unread mail. Try Snooze, then Undo. Under Settings, remove the last account and reopen to see sign-in.
3. Assist is optional. After reconnecting, select OpenAI or Claude under Settings → Assist. The provider permission and a valid API key are required for live AI calls. Enabling Assist alone leaves “Let Assist judge what needs me” off. Its switch shows a separate disclosure. Cancel leaves it off.
4. For a walkthrough without credentials or charges, https://letterglance.diegozhou.com/ uses sample mail and simulated AI. A dummy key works only in that demo. It does not exercise OAuth or a live provider.
```

## Google OAuth verification (Google Cloud console)

`gmail.modify` is a **restricted** scope, so the OAuth consent screen must pass restricted-scope verification
to remove the "unverified app" screen and the limit of 100 new users. In Testing, only listed test users can sign in.

Google's developer guide asks for the annual third-party security assessment (CASA) when an app accesses restricted
data from or through a third-party server; its help center words the rule more broadly. Letterglance has no server, but
Assist sends mail to the user's AI provider, so describe that data flow plainly and let Google decide. The Trust & Safety
team says when an assessment is needed; don't buy one before that.

**Order:**

1. Finish the checks with a real account, then verify `diegozhou.com` in Search Console ("Custom domain" below).
2. **Branding:** fill in the app name, support email, home page and privacy policy, with
   `diegozhou.com` and `chromiumapp.org` (the sign-in redirect) as authorized domains. Choose **Verify
   Branding**, then **Publish branding** within 7 days. Data access can't be reviewed before this.
3. **Clients:** once 0.3.0 is live in the store, delete the old **Chrome Extension** client. Only 0.2.0 and earlier use it, and the
   demo video has to show every client in the project.
4. **Audience:** choose **Publish app**. Anyone can now sign in past the unverified-app screen, up to 100 new users in
   total until verification passes.
5. **Verification Center:** submit `gmail.modify` with the justification, data handling and demo video below. Watch the
   support and developer contact emails for questions.

**Scope:** `https://www.googleapis.com/auth/gmail.modify`

**Why this scope** (justification field):

> Letterglance is a Chrome extension that shows the user's unread Gmail messages in the browser toolbar and lets
> them manage mail. It reads the sender, recipients, subject and preview. Opening a message loads its text
> and attachment metadata and can prefetch adjacent messages for navigation. Unless the user turns it off, it also reads
> the headers and preview of unread spam to list mail that may be for them, such as an interview request.
> At the user's request it changes labels, removing UNREAD to mark a message as read,
> removing INBOX to archive it, adding TRASH to delete it, adding or removing STARRED, and moving a message from SPAM to INBOX, plus the reverse of each for
> Undo. It sends a message only
> when the user writes a reply in the extension and sends it: the reply is saved as a draft in the user's Gmail
> for its Undo window (5 seconds by default) and then sent. Undo cancels the send and attempts to restore the
> text and delete the draft. The one other message it can send is the unsubscribe email a marketing sender asks for,
> after the user sees its recipient and text and confirms. The scopes gmail.readonly and
> gmail.metadata cannot change labels, draft or send, so they cannot mark mail as read, archive it or reply,
> which is the extension's core function. gmail.modify is the narrowest single scope that allows all of this.
> Mail the user deletes moves to Gmail's Trash, where it can be restored. Letterglance deletes nothing permanently,
> apart from the draft of a reply the user undoes.

**Data handling** (security questions):

> The extension reads and manages mail in the browser. Gmail requests go directly from the extension to
> gmail.googleapis.com over HTTPS. When the user confirms an unsubscribe, the browser may also send the standard one-click
> request (RFC 8058) to the address the sender gave, with no cookies and no mail content. The developer operates no servers and never receives or stores Gmail data.
> The extension keeps inbox and starred previews, cached message bodies, sender lookups, signatures,
> pending reply metadata, matches found in spam and account-picker tokens in browser session memory. Search results stay in the
> open popup. Persistent data includes account configuration, settings, the popup frame, newest arrival
> times for the inbox and spam, for snoozed messages, account, message and thread IDs and the wake time, and, while a
> reply waits to be sent, the account it is sent from.
>
> Optional Assist feature: off by default. To turn it on, the user chooses OpenAI or Anthropic, pastes their
> own API key and agrees to an on-screen statement of what is sent. After that, and only when the user clicks
> Summarize or Suggest replies on a message, that one message's sender, subject and text are sent directly
> from the browser to the chosen provider's API (api.openai.com or api.anthropic.com) under the user's own key.
> Search's Ask button sends the words the user typed and today’s date. Optional additional instructions the user writes in
> Settings are sent with summaries and reply suggestions only. A separate, opt-in switch with its
> own consent statement, Let Assist judge what needs me, sends the sender, subject, Gmail snippet (never the body)
> and arrival date of up to 50 of the newest unread messages across accounts on open, plus new arrivals while the popup is open, with whether each was
> addressed to the user, is a reply or comes from someone they have written to. The answer picks the messages that
> need the user and gives one line about each. Messages recognized as holding a sign-in code are not sent, nor is
> mail Gmail filed under Promotions unless a person sent it straight to the user. Nothing is sent in the background, summaries and
> suggestions are kept only while the popup is open, these judgements stay in chrome.storage.session (memory) until
> the browser closes, and Gmail data is never used to train models by Letterglance.
>
> Unless that switch is on, the glance (what needs the user) runs locally without AI. The badge and notifications
> always do. It searches Gmail for whether the user has written
> to or starred a sender, and saves the user's "Doesn't need me" and "Always show" choices as two hidden labels
> in the user's own Gmail, added only when the user chooses one. The Assist API key is
> stored encrypted (AES-GCM, non-extractable key in the extension's IndexedDB) in chrome.storage.local on the
> user's device and deleted when the user turns Assist off.

**Demo video** (unlisted YouTube link, **TODO** record):

1. Show the OAuth consent screen with the app name and the Gmail scope.
2. Open the popup: the unread list from the connected account.
3. Mark a message as read, then show it read in Gmail; archive one and show it archived; delete one and show it in Trash; use Undo.
4. Open a message to show its text being displayed.
5. Show Settings > Assist: choose a provider, paste a key, read the consent statement, Agree and turn on, and
   Chrome's permission prompt for the provider's site.
6. Open a message and click Summarize; in the DevTools network tab, show the one request going to the
   provider and nothing else leaving the browser besides googleapis.com.
7. Open the reply box, click Suggest replies, pick one and edit it before sending.
8. Back in the inbox, show the verdict, choose "Doesn't need me" on a row and show the hidden label in Gmail.
   Turn on Let Assist judge what needs me, read its consent statement, reopen the popup and show the requests
   carrying only senders, subjects, previews, arrival dates and the listed facts.
9. Show Settings > Remove key and turn off, and Settings > remove account.

**Other requirements:** app homepage and privacy policy on a verified domain (`diegozhou.com`, see "Custom domain" below), the app name and logo on the
consent screen matching the store listing, and the support email diego.zq.chou@gmail.com (the same contact as the privacy policy).

## OAuth client for the store build

1. Use the existing Letterglance store item ID `eoobaofkejchldbiglegniejoolabdjp`.
2. In Google Cloud, create a **Web application** OAuth client with the redirect URI
   `https://eoobaofkejchldbiglegniejoolabdjp.chromiumapp.org/`.
3. Put its client ID in `oauth.local.json`, and the public key from **Package > View public key** as `key`:

   ```json
   { "webClientId": "…apps.googleusercontent.com", "key": "MIIBIjANBg…" }
   ```

   With the key, `npm run build` produces an unpacked extension with the same ID as the store item, so the same
   OAuth client works while you test locally. The store package never includes the key.
4. Run `npm run package:store` and upload the new zip.

## Custom domain

The demo and privacy policy are served at https://letterglance.diegozhou.com from GitHub Pages. `diegozhou.com` itself stays on Vercel.

1. **Namecheap, Advanced DNS** for `diegozhou.com`: add a CNAME record, host `letterglance`, value `bruscheto.github.io.`
2. **GitHub, repository Settings > Pages:** Custom domain `letterglance.diegozhou.com`, save, wait for the DNS check,
   then turn on **Enforce HTTPS**. The site deploys from Actions, so no `CNAME` file is needed.
3. **GitHub, profile Settings > Pages:** add and verify `diegozhou.com` (a TXT record) so no other account can claim
   the subdomain.
4. **Google Search Console:** add a Domain property for `diegozhou.com` and verify it with the TXT record it gives.
   Use the same Google account as the Cloud project.
5. **Google Auth Platform > Branding:** Authorized domain `diegozhou.com`; Application home page
   https://letterglance.diegozhou.com/; Privacy policy link https://letterglance.diegozhou.com/privacy.html.


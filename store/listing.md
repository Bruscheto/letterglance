# Chrome Web Store and Google OAuth submission

Copy for the Chrome Web Store dashboard and the Google Cloud OAuth verification form. Fill in the items marked
**TODO** before submitting. Everything here describes what the code does today; update it if behaviour changes.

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
You have a few Gmail accounts, and most of what lands in them can wait. Letterglance tells you when something can't.

Click the icon and read the first line. "Nothing clearly needs you." Close it and get back to what you were doing. "2 need you." Those two are right at the top, whichever account they came to, and you can answer them without opening Gmail.

How does it know?

It looks for sign-in codes that still work and things you have to confirm, and for mail a real person sent straight to you: someone you've written to before, someone whose mail you've starred, a reply, or a message Gmail marked important. Newsletters, receipts and the rest stay folded underneath. If it gets someone wrong, tell it once with "Always show" or "Doesn't need me". This part runs in your browser, without AI. It keeps to what it can be sure of, so it will miss some things. If you want it to catch more, you can let AI judge new mail too.

The number on the icon and the notifications follow that rule unless you change it, so a newsletter won't interrupt you. While Chrome is open, new mail is checked every 30 seconds.

It looks in spam too. If a note from someone you've written to ends up there, or a personal email about an interview, Letterglance points it out. You decide whether to move it.

What you can do without opening Gmail:

- Read the whole message and send a quick reply, with a few seconds to take it back
- Mark as read, archive, star or snooze, and undo it if you slip
- Search all your accounts at once
- Do most of it from the keyboard

Who can see your mail?

Mail goes straight from Google to your browser. Letterglance has no servers and no analytics, so nobody here ever sees it. It never deletes mail and only sends the replies you write. The code is open if you'd like to check: https://github.com/Bruscheto/letterglance

Want AI? It's there, but off.

Add your own OpenAI or Claude key and Letterglance can summarize a long email, suggest replies, search in plain words, or judge which new messages need you and tell you in one line what each wants. The provider you pick gets the message when you ask for a summary or replies, and your words when you ask it to search. Judging new mail has its own switch. With that on, opening the popup sends the sender, subject, preview and arrival date of up to 50 of your newest unread messages, and whether each was addressed to you, is a reply or comes from someone you've written to. Messages recognized as holding a sign-in code are left out, and so are most of Gmail's Promotions.

Works in English and Simplified Chinese.
```

### Simplified Chinese listing (zh_CN)

The name and summary come from `_locales/zh_CN/messages.json` (the name stays "Letterglance"); enter the
description in the dashboard under Chinese (China). **TODO:** reviewed by a Chinese reader.

**Summary:**

> 看一眼就知道哪个 Gmail 账号有事要你处理，不打开 Gmail 也能回复。

**Description:**

```text
好几个 Gmail 账号，来回点开看，大多是简报、收据和通知。Letterglance 帮你先看一眼：到底有没有需要你处理的。

点一下工具栏图标，看第一行就够了。“没有明显需要你处理的邮件。”关掉，接着忙你的。“2 封需要你处理。”这两封就排在最上面，不管来自哪个账号，直接回就行，不用打开 Gmail。

它怎么知道哪些需要我？

它会找还没过期的验证码、需要你确认的事，还有真人直接写给你的邮件：你给对方写过信，给对方的邮件加过星标，对方在回复之前的邮件，或者 Gmail 把这封标成了重要。简报、收据这些都收在下面，想看再展开。如果它判断错了，告诉它一次就好：“始终显示”或“不需要我处理”。这一步在你的浏览器里完成，不用 AI。它只挑有把握的，所以会漏掉一些。想让它多抓一些，可以让 AI 也来判断新邮件。

图标上的数字和新邮件通知默认也按这个规则来，所以不会因为一封简报打扰你。Chrome 打开时，每 30 秒检查一次新邮件。

垃圾邮件它也会看一眼。你写过信的人发来的邮件，或者真人写的面试邮件，如果进了垃圾邮件，它会告诉你。要不要移出来，由你决定。

不打开 Gmail，你可以：

- 看完整封邮件，顺手回几句，发出前还有几秒可以反悔
- 标为已读、归档、加星标，或者延后再看，点错了能撤消
- 一次搜索所有账号
- 大部分操作用键盘就能完成

我的邮件会被别人看到吗？

邮件直接从 Google 传到你的浏览器。Letterglance 没有服务器，也不做数据分析，所以我们看不到你的邮件。它从不删除邮件，只发送你自己写的回复。代码是公开的，欢迎查看：https://github.com/Bruscheto/letterglance

想用 AI 也可以，默认是关的。

填上你自己的 OpenAI 或 Claude 密钥，它可以总结长邮件、建议怎么回、用平常说话的方式搜索，或者判断哪些新邮件需要你处理，用一句话告诉你每封想让你做什么。你要总结或回复建议时，那封邮件会发给你选的服务商；你让它搜索时，发送的是你输入的文字。判断新邮件有单独的开关，开启后，打开弹出窗口时会发送最多 50 封最新未读邮件的发件人、主题、预览和收到日期，以及每封是否直接发给你、是否为回复、你是否给发件人写过信。识别出含有验证码的邮件不会发送。

支持英文和简体中文。
```

### Release note

0.3.0 (enter the English text; under Chinese (China), the Chinese one). 0.2.1 was never published, so its changes are included:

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
| Screenshots (1–5) | 1280×800 | `store/screenshots/1-glance.png` to `5-settings.png`, a caption on the left and the popup on the right |
| Small promo tile | 440×280 | `store/promo/small-440x280.png`: icon, name and "Does anything need you?", with the inbox popup on the right (24-bit PNG, no alpha) |
| Marquee promo tile | 1400×560 | `store/promo/marquee-1400x560.png`: the 1-glance headline with the inbox popup (24-bit PNG, no alpha) |

## Privacy practices tab

**Single purpose:**

> Letterglance shows unread Gmail messages from the accounts the user connects in the browser toolbar, and lets
> the user read, mark as read, archive, snooze and reply to them, with optional AI help (summaries, reply
> suggestions and search) through the user's own OpenAI or Anthropic API key.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `identity` | Signs the user in to Gmail with Google OAuth, for each Google account the user chooses in Google's account picker. |
| `storage` | Saves the user's connected accounts, settings and snooze times, and keeps unread-mail summaries in memory so the popup opens instantly. |
| `alarms` | Checks for new mail every 30 seconds in the background and brings snoozed messages back at the time the user picked. |
| `notifications` | Tells the user about new mail and snoozed messages coming back, if they turn notifications on. |
| `offscreen` | Plays the short new-mail sound the user picked in Settings. A service worker cannot play audio, so a hidden offscreen page plays it and nothing else. |
| Host `https://gmail.googleapis.com/*` | Calls the Gmail API to read unread messages, including unread spam when the spam check is on, to mark them read, archive, star or snooze them or move them out of spam when the user asks, to send the replies the user writes (kept briefly as a Gmail draft so Undo works), and to read the user's Gmail signature for those replies. |
| Optional host `https://api.openai.com/*` | Requested only when the user turns on Assist with OpenAI and pastes their own API key. Sends the message the user chose to summarize or reply to, the words they typed in search, and, only if the user also turns on Let Assist judge what needs me, the sender, subject, preview and arrival date of up to 50 of their newest unread messages while the popup is open, with whether each was addressed to them, is a reply or comes from someone they have written to. Removed when Assist is turned off. |
| Optional host `https://api.anthropic.com/*` | The same, for users who choose Claude. |

**Disclosure and consent:** before Assist sends anything, and before Let Assist judge what needs me turns on, a confirmation
sheet in the popup shows what is sent, to which provider and when; the feature turns on only from its "Agree and
turn on" button. Settings, About your data repeats it at any time.

**Remote code:** No, I am not using remote code. All JavaScript, fonts and images ship in the package.

**Data usage** (check these boxes):

- [x] Personally identifiable information: the email addresses of connected accounts
- [x] Authentication information: Google OAuth access tokens, kept in memory only, and the user's own AI
  provider API key if they turn on Assist
- [x] Personal communications: email senders, subjects, previews and message text

**Certifications** (all three are true for this code; sending a message to the user's chosen AI provider,
only on their request and with their consent, is a user-facing feature of the single purpose):

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes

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
> removing INBOX to archive it, adding or removing STARRED, and moving a message from SPAM to INBOX, plus the reverse for
> Undo. It sends a message only
> when the user writes a reply in the extension and sends it: the reply is saved as a draft in the user's Gmail
> for its Undo window (5 seconds by default) and then sent. Undo cancels the send and attempts to restore the
> text and delete the draft. The scopes gmail.readonly and
> gmail.metadata cannot change labels, draft or send, so they cannot mark mail as read, archive it or reply,
> which is the extension's core function. gmail.modify is the narrowest single scope that allows all of this.
> Letterglance never deletes mail, apart from the draft of a reply the user undoes.

**Data handling** (security questions):

> The extension reads and manages mail in the browser. Gmail requests go directly from the extension to
> gmail.googleapis.com over HTTPS. The developer operates no servers and never receives or stores Gmail data.
> The extension keeps inbox and starred previews, cached message bodies, sender lookups, signatures,
> pending reply metadata, matches found in spam and account-picker tokens in browser session memory. Search results stay in the
> open popup. Persistent data includes account configuration, settings, the popup frame, newest arrival
> times for the inbox and spam and, for snoozed messages, account, message and thread IDs and the wake time.
>
> Optional Assist feature: off by default. To turn it on, the user chooses OpenAI or Anthropic, pastes their
> own API key and agrees to an on-screen statement of what is sent. After that, and only when the user clicks
> Summarize or Suggest replies on a message, that one message's sender, subject and text are sent directly
> from the browser to the chosen provider's API (api.openai.com or api.anthropic.com) under the user's own key.
> Search's Ask button sends only the words the user typed. Optional additional instructions the user writes in
> Settings are sent with summaries and reply suggestions only. A separate, opt-in switch with its
> own consent statement, Let Assist judge what needs me, sends the sender, subject, Gmail snippet (never the body)
> and arrival date of up to 50 of the newest unread messages while the popup is open, with whether each was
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
3. Mark a message as read, then show it read in Gmail; archive one and show it archived; use Undo.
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


## Why

A reply sent from Letterglance ends with the typed text and nothing else. The same reply written in Gmail ends with the account's signature, so people who rely on a signature (name, role, phone) send replies that look unfinished, and recipients notice the difference between replies from the popup and from Gmail.

## What Changes

- **Replies end with the Gmail signature of the sending address.** The signature is read from `users.settings.sendAs.list` (the entry whose address matches the reply's From, or the primary address), converted from HTML to plain text, and appended after a blank line and the conventional `-- ` separator. Links keep their address as `text <url>`; images are dropped.
- **The composer shows it.** The signature appears read-only under the reply box, so what is sent is what is seen. An account without a signature shows nothing and sends nothing extra.
- **Reply suggestions stay signature-free.** The replies prompt already asks for no signature; the signature is added only when sending.
- No Settings switch (the user's choice, Dec 2026): Gmail's own signature setting decides.

## Capabilities

### Modified Capabilities
- `replies`: a sent reply ends with the sending address's Gmail signature, shown in the composer.

## Impact

- Gmail: `settings/sendAs` is already called by the glance and is authorized by the existing `gmail.modify` scope (Google lists `gmail.modify` among the scopes for `users.settings.sendAs.list`), so no new permission.
- New: `src/gmail/signature.ts` (HTML to text, per-account cache in `chrome.storage.session` only).
- Changed: `src/gmail/client.ts` (`replyMime`, `sendReply` and `createReplyDraft` take the signature), `src/gmail/useMailActions.ts` and `src/gmail/useGmailMail.ts` (load signatures, pass the sending account's), `src/shared/types.ts` (`AccountView.signature`), `src/popup/PeekParts.tsx` and `popup.css` (read-only preview), `src/mock/` (sample signatures).
- Privacy: the signature is the user's own text and stays in memory and `chrome.storage.session`; nothing goes to `chrome.storage.local`.

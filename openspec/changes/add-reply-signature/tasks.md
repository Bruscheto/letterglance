## 1. Signature

- [x] 1.1 Confirm `users.settings.sendAs.list` returns `signature` under `gmail.modify` (Google's reference lists the scope; the glance already calls it)
- [x] 1.2 `src/gmail/signature.ts`: HTML to plain text, pick the sending address, cache in `chrome.storage.session`
- [x] 1.3 `src/gmail/client.ts`: `replyMime` appends the signature after `-- `
- [x] 1.4 Load signatures in `useGmailMail`, pass the sending account's to `reply`; clear the cache when an account is removed
- [x] 1.5 Composer shows the signature read-only; sample signatures in the prototype
- [x] 1.6 Tests: MIME with and without a signature, HTML conversion, address choice
- [ ] 1.7 With a real account, send a reply and check the signature in the recipient's copy

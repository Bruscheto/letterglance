# Sample mail

Made-up messages with the structure that real senders use: nested layout tables, text sizes set to zero and set again, conditional comments, hidden previews, words split across spans. Never put real mail here, not even with names changed.

- `data-left-out` marks text that the popup leaves out on purpose, such as a hidden preview or the quoted earlier message. Everything else must be shown.
- `expected/` holds the layout read from each message, one part per line.

When a real message is shown wrongly, rebuild its structure here with invented text, and check that the tests fail before you fix the reader. Then run `UPDATE_MAIL=1 npm run test:unit` and read the change in `expected/`.

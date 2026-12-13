## Why

A student interviewed for a campus club never saw the interview email: Gmail put it in spam and deleted it 30 days later. Letterglance could not have helped, because it reads only the inbox and its search leaves spam out. Mail like that is the costliest kind to miss, and it often comes from exactly the senders spam filters distrust: clubs, startups and small companies whose mail is badly set up, or who write from a personal Gmail address.

## What Changes

- **A spam check.** About every 15 minutes while Chrome is open, Letterglance looks at unread spam for two kinds of mail: from someone the user has written to, and written by hand to the user about an interview, an assessment or their application.
- **Its own quiet row.** Matches show under the verdict as "1 in spam may be for you" and stay until the user deals with them. Each says who sent it, why it matched and how far Gmail trusts the sender.
- **One notification per match**, and at most one a day from people the user has never written to.
- **The user decides.** "Not spam" moves a message to the inbox. Letterglance moves nothing by itself and shows no text or links from spam.
- **Still local rules.** No AI, no server, no new Gmail scope. One setting turns it off.

## Capabilities

### New Capabilities
- `spam-check`: finding mail in spam that may be for the user, and moving it to the inbox on request.

## Impact

- `src/shared/spam.ts` (new): the matching rule, and sender trust, as pure functions.
- `src/gmail/`: list spam, read Gmail's authentication result, move a message out of spam.
- `src/extension/`: the check and its notification.
- `src/popup/`: the spam row and one switch. New strings in English and Simplified Chinese.
- `src/mock/`: two sample messages in spam.
- `privacy.html`, the store notes and the Google verification answers mention spam before this ships.
- Version 0.3.0, which is also the version for Google's review. 0.2.1 was never published.

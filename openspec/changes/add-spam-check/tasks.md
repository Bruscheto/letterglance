## 0. Find out before building

- [x] 0.1 Read a year of one job seeker's hiring mail outside spam and correct the rule (design.md, Context)
- [x] 0.2 The user looked at their own spam: empty, real mail lands there only now and then
- [ ] 0.3 Ask five job seekers whether an important email ever went to spam. If none can name one, keep this small and don't build the launch around it
- [x] 0.4 A school account connects
- [ ] 0.5 With a real account, confirm that `format=metadata` returns Gmail's `Authentication-Results`, that listing the `SPAM` label works, and that one `messages.modify` call moves a message to the inbox
- [x] 0.6 The user answers the two open questions in design.md

## 1. Rule

- [x] 1.1 `src/shared/spam.ts`: what matches, with rewritten examples as tests; never commit real mail, this repository is public
- [x] 1.2 Sender trust: no DMARC policy, policy `none`, no authentication at all, forged and missing headers
- [x] 1.3 The show and notify table

## 2. Check

- [x] 2.1 List spam, first check without notifying, then every 15 minutes; forget an account's matches when it is removed
- [x] 2.2 Notification once per message, also after a restart, and one a day for senders who are not contacts
- [x] 2.3 "Not spam" and Undo
- [x] 2.4 Off means no spam requests

## 3. Popup

- [x] 3.1 Spam row with reason, notes, "Not spam" and "Open in Gmail"; no text or links
- [x] 3.2 Switch in Settings; English and Chinese strings
- [x] 3.3 Demo: a contact and a club interview in spam

## 4. Disclosures

- [x] 4.1 `privacy.html`, About your data, store permission text and the Google verification answers
- [x] 4.2 README, store description and the 0.3.0 release note. Say "while Chrome is open"

## 5. Verification

- [x] 5.1 `npm test`, `npm run test:browser`, `npm run build`, `npm run package:store`
- [ ] 5.2 With two real accounts: an interview request put in spam by hand shows up with the right note and moves back with "Not spam"
- [ ] 5.3 The user reviews the Chinese strings

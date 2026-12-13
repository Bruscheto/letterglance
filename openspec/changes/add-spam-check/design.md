## Context

The first plan had two parts: let interview mail from strangers and hiring platforms through the glance, and check spam. One job seeker's mailbox, one year back, was read on 12 December 2026 to test it. It is a small sample, and the tool used could not see spam. The user then checked: their spam folder is empty, real mail lands there only now and then when a sender is badly set up, and their school account connects to Letterglance.

| Found | What it means |
| --- | --- |
| Two interview or assessment requests still in the inbox, both written by a recruiter and marked important by Gmail | The current rule already shows them |
| One interview request lost to spam, from a student club | Only a spam check would have caught it |
| Mail from two hiring platforms (Ashby and iCIMS), all receipts and rejections, all marked important | No platform interview request to learn from yet; Gmail's important mark does not separate requests from rejections |
| A university newsletter titled "Tips for submitting your video interview", marked important | The word "interview" alone would have raised a false alarm |
| A real employer that writes from a personal `gmail.com` address | A personal address is not proof of a scam |

Real mail in spam is rare, so this is insurance, not a reason to open Letterglance every day. It has to stay small and must not add noise. It still comes before the inbox rule, which has no example of a miss yet.

So the spam check comes first. The inbox rule waits for mail that shows it is needed (see Deferred).

## Goals / Non-Goals

**Goals**
- A real message in spam is seen days before Gmail deletes it, not after.
- Badly set up but honest senders are found, not filtered out again.
- Scams get no better a place to stand than they have now.

**Non-Goals**
- Keeping mail out of spam. Gmail decides that.
- Alerts while Chrome is closed, or on a phone.
- A second spam folder: newsletters and receipts that landed in spam are not shown.

## Decisions

**What is shown.** Unread mail in spam, with one of the account's addresses in `To`, from a sender not set to "Doesn't need me", and one of:

1. *A contact.* The user has written to this address before.
2. *Written by hand about an interview.* Not automated, no bulk headers, and the subject or preview mentions an interview, an assessment, a coding challenge, or next steps for an application. English and Simplified Chinese phrases.

**How far Gmail trusts the sender is a label, not a gate.** Requiring Gmail's domain check to pass would hide the people this is for. The result is read from the topmost `Authentication-Results` header, which must be from `mx.google.com` because the sender can write the ones below it:

- *Confirmed:* `dmarc=pass`, or no DMARC result and an SPF or DKIM pass for the domain in `From`.
- *Failed:* `dmarc=fail` where the domain's policy is `quarantine` or `reject`: the domain asks others not to trust such mail.
- *Not confirmed:* everything else, including `dmarc=fail` with the policy `none`, which is how a half-finished setup looks. An honest small sender and a forgery look the same here.

| | Confirmed | Not confirmed | Failed |
| --- | --- | --- | --- |
| Contact | Show and notify | Show and notify, with "Gmail couldn't confirm the sender" | Show, with "This may not be from acme.com" |
| Not a contact | Show and notify, with "You haven't written to this sender before" | Show and notify, with both notes | Not shown |

An earlier draft searched the mailbox for the sender's company or club and notified only when it found one. That was most of the work in this change, it failed whenever a club signs with a slightly different name, and it guards against a flood this sample does not have. A limit does the same job: people who are not contacts cause at most one notification a day per account. The rest wait in the row. If other users' spam turns out to be full of hand-written job offers, the search can come back.

**Showing it.** One folded row right under the verdict, above the mail that needs the user, so it shows without scrolling. Open, it lists sender name, full address, subject, why it matched and the notes from the table. It does not change the verdict or the badge. The actions are "Not spam" and "Open in Gmail", which opens Gmail's spam view with Google's own warning. No preview, text, links, attachments, reply or Assist until the message is in the inbox.

**First check.** It reads up to 100 unread messages already in spam and fills the row without notifying, so someone who installs Letterglance sees at once whether something is waiting there. Later checks read at most 25 new ones.

**Notification.** At most once per message and by the limit above, titled "In spam: Dana Okafor" with any note in the text, when notifications are not off and outside quiet hours. Clicking opens the message in Gmail's spam view.

**Moving it.** "Not spam" removes `SPAM` and adds `INBOX` in one `messages.modify` call. Undo reverses it.

**Cost.** One list call (5 units) and one metadata call (20 units) per new message: about 2,000 units for the first check and 505 at most later, against 6,000 a minute per user. The one-minute alarm starts the check when 15 minutes have passed.

**Storage.** Matches and checked ids stay in `chrome.storage.session`. The arrival time of the newest spam checked per account goes to `chrome.storage.local`, next to the inbox time already kept there, so a restart does not notify again. It holds no sender, subject or message id.

**Google review.** The scope stays `gmail.modify`, but the privacy policy lists what Letterglance reads and does not mention spam. It has to before 0.3.0 ships, as do the verification answers.

## Risks / Trade-offs

- **Scams.** Some fake recruiters will be in the row, and the first notification may be about one of them. Mitigation: every doubt is written in the notification and next to the sender, one notification a day at most from people who are not contacts, nothing can be read or clicked here and nothing moves by itself.
- **A noisy row.** If spam is full of hand-written job offers, the row stops being worth opening. The one mailbox checked had none. Ask the first users.
- **Little evidence.** One lost email shows that this happens, not how often.
- **School accounts.** One university's accounts connect. Others may block apps Google has not verified.
- **Promises.** Copy says "while Chrome is open" and never that mail is kept out of spam.

## Deferred: interview mail in the inbox

A recruiter's first email that Gmail does not mark important, and interview requests from `no-reply` addresses, still stay folded. A rule for them needs real examples: none turned up in this sample. What the sample did show, for later: automated senders need a clear request such as "schedule your interview", never just the word "interview"; Ashby sends from `no-reply@ashbyhq.com` for every company; iCIMS uses a different address at `talent.icims.com` for each message, so sender choices do not stick there.

## Decided by the user

On by default, announced in the release note. The arrival time of the newest spam checked and the time of the last notification about a stranger go to disk, per account, and nothing else.

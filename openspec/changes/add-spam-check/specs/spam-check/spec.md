## ADDED Requirements

### Requirement: Find mail in spam that may be for the user
While Chrome is open and the spam check is on, Letterglance SHALL check each connected account's unread spam about every 15 minutes. It SHALL show mail addressed directly to the user that comes from an address the user has written to, or that looks written by hand and is about an interview, an assessment or the user's application. The check SHALL run locally, without AI.

#### Scenario: A contact in spam
- **WHEN** mail arrives in spam from an address the user has written to
- **THEN** the popup shows it in the spam row

#### Scenario: Club or small company
- **WHEN** someone the user has never written to sends them a hand-written interview request, and it lands in spam
- **THEN** the popup shows it in the spam row, whether or not Gmail could confirm the sender

#### Scenario: Bulk mail about interviews
- **WHEN** a newsletter or job alert in spam mentions interviews
- **THEN** Letterglance does not show it

#### Scenario: Already in spam at the first check
- **WHEN** the check runs for the first time on an account with a matching message in spam
- **THEN** the message is in the spam row and no notification is sent

### Requirement: Say how far the sender can be trusted
Letterglance SHALL read only the authentication result Gmail added. It SHALL show a note next to a sender Gmail could not confirm, a sender that failed a domain's enforced policy, and a sender the user has never written to. It SHALL NOT show a sender the user has never written to whose mail failed an enforced policy.

#### Scenario: Forged authentication header
- **WHEN** the only passing result is in a header that Gmail did not add
- **THEN** the sender counts as not confirmed

#### Scenario: Unfinished setup
- **WHEN** mail fails DMARC for a domain whose policy is `none`
- **THEN** the sender counts as not confirmed, not as failed

### Requirement: Keep spam apart
Matches SHALL appear in their own folded row until they are handled or leave spam, and SHALL NOT change the verdict or the badge. Until a message is in the inbox, the popup SHALL show only its sender, address, subject, the reason it matched and the notes, and SHALL NOT send any of it to an AI provider.

#### Scenario: Nothing else needs the user
- **WHEN** no inbox message needs the user and one message in spam matches
- **THEN** the verdict is "Nothing needs you." and the row under it says that one message in spam may be for the user

#### Scenario: Look closer
- **WHEN** the user opens a match
- **THEN** Gmail opens its own spam view, and Letterglance shows no text, links or attachments

### Requirement: Move only on request
Letterglance SHALL move a message out of spam only when the user chooses "Not spam", and SHALL offer Undo.

#### Scenario: Not spam
- **WHEN** the user chooses "Not spam"
- **THEN** the message moves to the Gmail inbox and follows the usual glance rule

### Requirement: Notify once and rarely
Letterglance SHALL notify at most once per match, and at most once a day per account about senders the user has never written to. It SHALL NOT notify about a sender that failed an enforced policy. The notification SHALL say that the message is in spam and repeat any note, and SHALL follow the notification setting, quiet hours and each account's switch.

#### Scenario: Interview request from a badly set up sender
- **WHEN** someone the user has never written to sends an interview request, Gmail can't confirm the sender, and it lands in spam
- **THEN** Letterglance notifies, and the notification says both that it is in spam and that the sender is not confirmed

#### Scenario: Second one the same day
- **WHEN** another match from someone the user has never written to arrives the same day
- **THEN** it is in the spam row and does not notify

#### Scenario: Chrome restarts
- **WHEN** Chrome restarts after a match was notified
- **THEN** the same message does not notify again

### Requirement: Turn it off
The user SHALL be able to turn the spam check off, after which Letterglance makes no request for spam.

#### Scenario: Check turned off
- **WHEN** the user turns the spam check off
- **THEN** the spam row disappears and no further spam is read

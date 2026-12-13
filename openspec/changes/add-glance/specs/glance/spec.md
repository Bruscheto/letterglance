## ADDED Requirements

### Requirement: The inbox opens with a verdict
When the inbox has unread mail, the inbox view SHALL show one verdict line under the sorting bar and above the list, stating how many unread messages need the user in the current account tab, or across all accounts on All. The copy SHALL be "Nothing needs you.", "1 needs you." or "N need you.".

#### Scenario: Nothing needs the user
- **WHEN** the user opens the popup and none of the 28 unread messages needs them
- **THEN** the popup shows "Nothing needs you." and, under it, one folded row "28 others can wait"

#### Scenario: Some messages need the user
- **WHEN** 2 of 30 unread messages need the user
- **THEN** the verdict reads "2 need you.", those 2 messages follow it, and one folded row "28 others can wait" comes after them

#### Scenario: Empty inbox
- **WHEN** the inbox has no unread mail
- **THEN** the popup shows its usual caught-up state, with no verdict and no others row

#### Scenario: Account tab
- **WHEN** the user switches from All to one account's tab
- **THEN** the verdict, the needs-you rows and the others count cover only that account

### Requirement: Needs you is decided by rules
Unless the sender has a per-sender override, a message SHALL need the user only when it is unread in the inbox, was sent by a person, was addressed to the user directly, and at least one of these holds: the user has sent mail to that sender before, the user has starred mail from that sender before, or Gmail marked it important without filing it under promotions, social, updates or forums. A person SHALL mean a sender that is not automated, with no `List-Id` or `List-Unsubscribe` header. Directly SHALL mean one of the account's addresses is in `To`. This decision SHALL NOT call any AI provider.

#### Scenario: A colleague writes to the user
- **WHEN** Dana, whom the user has emailed before, sends a message addressed to the user
- **THEN** the message needs the user, with the reason "You've written to Dana before"

#### Scenario: The user is only in Cc
- **WHEN** a known correspondent sends a message with the user only in `Cc`
- **THEN** the message is in others

#### Scenario: A newsletter from a person's address
- **WHEN** a message comes from a personal-looking address but has a `List-Unsubscribe` header
- **THEN** the message is in others

#### Scenario: A first-time sender marked important
- **WHEN** a person the user never wrote to sends a direct message that Gmail labels important
- **THEN** the message needs the user, with the reason "Gmail marked this important"

#### Scenario: Replying teaches the rule
- **WHEN** the user replies to a message from others, and that sender writes again directly
- **THEN** the new message needs the user

#### Scenario: A sender the user starred before
- **WHEN** a person the user never wrote to, but whose mail the user starred before, sends a direct message
- **THEN** the message needs the user, with the reason "You starred <first name>'s mail before"

### Requirement: Each needs-you message shows why
Each needs-you row SHALL show one short reason for its place, without icons or middle-dot separators. When several reasons apply, the first in this order SHALL be shown: "You asked to always see <first name>", "You've written to <first name> before", "You starred <first name>'s mail before", "Gmail marked this important".

#### Scenario: Reason shown
- **WHEN** a needs-you row from a correspondent that Gmail also marked important is on screen
- **THEN** it shows "You've written to <first name> before"

### Requirement: Implicit signals only promote senders
Signals the user gives without choosing to (replying, starring) SHALL only make a sender's mail need the user. No implicit signal SHALL make a sender's mail stop needing the user, and no implicit signal SHALL write anything to Gmail.

#### Scenario: Archiving without opening
- **WHEN** the user archives 5 messages from Dana, a correspondent, without opening them
- **THEN** Dana's next direct message still needs the user

### Requirement: The user can adjust a sender
A needs-you row's menu SHALL offer "Doesn't need me", and the menu of a message in the others row SHALL offer "Always show <first name>". Each SHALL apply to that sender's address in that account by adding a hidden Letterglance label to the message it was chosen on, take effect at once, and put a confirmation with Undo in the footer status bar. "Always show" SHALL make every unread inbox message from the sender need the user. "Doesn't need me" SHALL keep every message from the sender in others, even when Gmail marks it important.

#### Scenario: Doesn't need me
- **WHEN** the user chooses "Doesn't need me" on a message from Lee
- **THEN** all of Lee's unread messages move to others, the verdict count updates, and the footer reads "Lee moved to others" with Undo

#### Scenario: Always show
- **WHEN** the user chooses "Always show Stripe" on a receipt in others
- **THEN** Stripe's unread messages appear under the verdict with the reason "You asked to always see Stripe"

#### Scenario: Undo
- **WHEN** the user chooses Undo in the footer after adjusting a sender
- **THEN** the sender's entry is removed and the messages return to where the rules put them

### Requirement: Adjusted senders are visible and removable
Adjusted senders SHALL be stored only as two Gmail labels per account, "Letterglance/Always show" and "Letterglance/Doesn't need me", hidden from Gmail's label and message lists. Letterglance SHALL keep no sender list in `chrome.storage.local`, `chrome.storage.sync` or `localStorage`; a cache MAY be kept in `chrome.storage.session`. Settings SHALL list each account's adjusted senders, read from those labels, with their mode and a Remove action that takes the label off that sender's messages.

#### Scenario: Reviewing
- **WHEN** the user opens Settings after adjusting two senders
- **THEN** the account's card lists both addresses with their modes

#### Scenario: Removing an entry
- **WHEN** the user removes Lee from the list
- **THEN** Lee's mail follows the rules again from the next render

#### Scenario: What is stored
- **WHEN** a sender is adjusted
- **THEN** the chosen message in Gmail gains the matching Letterglance label, and `chrome.storage.local` gains nothing

#### Scenario: Another computer
- **WHEN** the user signs in to Letterglance on another computer
- **THEN** the senders adjusted on the first computer are applied there too

### Requirement: Other unread mail folds into one row
All unread messages that do not need the user SHALL fold into a single row reading "N others can wait". Choosing the row SHALL open those messages in place in the usual order. Each popup open SHALL start with the row folded.

#### Scenario: Opening others
- **WHEN** the user clicks the others row or focuses it and presses `Enter`
- **THEN** the folded messages appear under it in the usual list order, and all usual row actions work on them

#### Scenario: Reopening the popup
- **WHEN** the user opened the others row, closes the popup and opens it again
- **THEN** the others row is folded

### Requirement: Glancing changes nothing in Gmail
Opening the popup, showing the verdict and showing needs-you rows SHALL NOT mark any message read, archive, snooze or label it.

#### Scenario: Glance and close
- **WHEN** the user opens the popup, sees "2 need you." and closes it
- **THEN** both messages are still unread in Gmail and still need the user on the next open

### Requirement: The badge counts what needs the user
A badge mode "Needs you" SHALL count needs-you messages that the user has not yet seen in the verdict. It SHALL be the default for new installs, and existing badge settings SHALL be kept. A needs-you message SHALL count as seen once it has been shown in the popup. Seen state SHALL be kept in `chrome.storage.session` only.

#### Scenario: New mail that needs the user
- **WHEN** the background check finds a new message that needs the user
- **THEN** the badge shows 1, even if 30 other messages are unread

#### Scenario: Seen at a glance
- **WHEN** the user opens the popup and the message appears under the verdict, then closes the popup
- **THEN** the badge clears, and the message still appears under the verdict on the next open until it is read, archived or snoozed

#### Scenario: Nothing needs the user
- **WHEN** 30 messages are unread and none needs the user
- **THEN** the toolbar shows no badge number

### Requirement: The verdict paints instantly
The verdict, the needs-you rows and the others row SHALL appear in the instant-open paint from `chrome.storage.session` when a snapshot exists, before the live check finishes.

#### Scenario: Reopening the popup
- **WHEN** the user reopens the popup within the same browser session
- **THEN** the verdict from the last snapshot appears at first paint, and the live result replaces it without moving unchanged rows

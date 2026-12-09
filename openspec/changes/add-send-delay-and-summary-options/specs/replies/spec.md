## ADDED Requirements

### Requirement: Undo send window
Sending a reply SHALL wait for the Undo send window chosen in Settings: Off, 5, 10, 20 or 30 seconds, 5 by default. During the window the footer SHALL show "Sending reply…" with Undo. Undo SHALL stop the send and put the text back in the reply box. With the window off, the reply SHALL be sent at once and the footer SHALL show "Reply sent" with no Undo.

#### Scenario: Default window
- **WHEN** the user sends a reply with the default setting
- **THEN** the footer shows "Sending reply…" with Undo, and the reply is sent 5 seconds later

#### Scenario: Undo
- **WHEN** the user chooses Undo inside the window
- **THEN** nothing is sent, and the reply box opens again with the text

#### Scenario: Window off
- **WHEN** the window is Off and the user sends a reply
- **THEN** the reply is sent at once and the footer shows "Reply sent" without Undo

### Requirement: A sent reply survives the popup closing
A reply SHALL be saved as a Gmail draft in its thread when the user sends it, and the background worker SHALL send that draft when the window ends, whether or not the popup is open. Pending sends SHALL be kept only as ids, the recipient's name, the signature's length and due times in `chrome.storage.session`. The reply text SHALL NOT be written to any extension storage. Undo SHALL delete the draft.

#### Scenario: Closing the popup inside the window
- **WHEN** the user sends a reply and closes the popup 1 second later
- **THEN** the reply is sent when the window ends

#### Scenario: Worker stopped inside the window
- **WHEN** Chrome stops the background worker before the window ends
- **THEN** the reply is sent the next time the worker starts or its alarm fires, at most about 30 seconds late

#### Scenario: Browser closed inside the window
- **WHEN** the browser closes before the window ends
- **THEN** the reply is not sent, and it remains in the account's Gmail Drafts

#### Scenario: Reopening the popup inside the window
- **WHEN** the user reopens the popup while a reply is still waiting
- **THEN** the footer shows "Sending reply…" with Undo for it, and Undo stops the send, reads the text back from the draft without the signature, deletes the draft and puts the text in that message's reply box

#### Scenario: Text can't be read back
- **WHEN** the user chooses Undo after reopening and Gmail does not return the draft's text
- **THEN** the reply is not sent and stays in Gmail's Drafts, and the footer says so

#### Scenario: Undo too late
- **WHEN** the user chooses Undo just as the worker has taken the reply to send it
- **THEN** the footer says it is too late to undo and the reply was sent

#### Scenario: Send fails
- **WHEN** Gmail rejects the send when the window ends
- **THEN** the draft stays in Gmail, and a notification, shown even in quiet hours, says the reply wasn't sent and is in Drafts; clicking it opens the thread in Gmail

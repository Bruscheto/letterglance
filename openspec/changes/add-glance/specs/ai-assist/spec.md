## MODIFIED Requirements

### Requirement: Requests happen only on a user action
Mail data SHALL go to a provider only after the user chooses Summarize or Suggest for a specific message, or when the user opens the popup with "Explain what needs me" turned on. In the second case, only the sender, subject and Gmail preview of at most 5 needs-you messages SHALL be sent, and only messages without a cached result. Search SHALL send only the text the user typed. The background worker, notifications, badge and list loading SHALL never call a provider.

#### Scenario: Opening a message
- **WHEN** the user opens a message in Peek with Assist on
- **THEN** no request goes to the provider until the user chooses Summarize or presses `Shift+S`

#### Scenario: Background check
- **WHEN** the background worker checks for new mail
- **THEN** it makes no request to `api.openai.com` or `api.anthropic.com`

#### Scenario: Opening the popup with Explain what needs me off
- **WHEN** Assist is on, "Explain what needs me" is off, and the user opens the popup
- **THEN** no request goes to the provider

### Requirement: No mail content on disk
Summaries, reply suggestions and message text SHALL live only in popup memory and SHALL be discarded when the popup closes. "What it asks" lines from "Explain what needs me" MAY also be kept in `chrome.storage.session`, which is held in memory and cleared when the browser closes, and SHALL NOT be written to `chrome.storage.local`, `chrome.storage.sync` or `localStorage`. The API key SHALL be stored only in `chrome.storage.local`, apart from settings, encrypted with a non-extractable AES-GCM key kept in the extension's IndexedDB. It SHALL never be synced, logged, stored in plain text or shown in full after saving.

#### Scenario: Closing the popup
- **WHEN** the popup closes after a summary was made
- **THEN** no summary, suggestion or message text remains in `chrome.storage.*` or `localStorage`

#### Scenario: Closing the browser
- **WHEN** the browser closes after the popup showed "what it asks" lines
- **THEN** no line remains in any storage area

#### Scenario: Key at rest
- **WHEN** a user has saved an API key
- **THEN** `chrome.storage.local` holds only ciphertext for it, and the plain key appears nowhere on disk

#### Scenario: Vault lost
- **WHEN** the stored key can no longer be decrypted
- **THEN** the Assist record is removed and Settings offers setup again

#### Scenario: Removing the key
- **WHEN** the user chooses Remove key
- **THEN** the key and consent record are deleted, the provider's host permission is removed, Assist turns off, and cached "what it asks" lines are cleared

## ADDED Requirements

### Requirement: Explain what needs the user
With Assist on, the Assist card SHALL offer an "Explain what needs me" switch, off by default. Turning it on SHALL require consent to text that names the provider and the data sent. When it is on and the popup opens, each needs-you row SHALL show one line, at most 120 characters, stating what the message asks of the user, in place of its snippet. Results SHALL be kept in `chrome.storage.session` only, so reopening the popup sends nothing again.

#### Scenario: Turning it on
- **WHEN** the user turns on "Explain what needs me"
- **THEN** the card shows what is sent, to which provider and when, and the switch stays off unless the user confirms

#### Scenario: Opening the popup
- **WHEN** 2 messages need the user and the switch is on
- **THEN** one request with those 2 messages' sender, subject and preview goes to the provider, and each row's snippet is replaced by a line such as "Wants your sign-off on the Q1 budget by Friday"

#### Scenario: Reopening the popup
- **WHEN** the user reopens the popup and the same 2 messages still need them
- **THEN** no request is sent, and the cached lines appear at first paint

#### Scenario: More than 5 messages need the user
- **WHEN** 8 messages need the user
- **THEN** only the 5 newest are sent, and the other 3 keep their snippets

#### Scenario: Invalid output
- **WHEN** the provider returns no line or an over-long line for a message
- **THEN** that row keeps its snippet, the footer shows no error for it, and the message is not sent again until the browser restarts

#### Scenario: Key rejected
- **WHEN** the provider rejects the key during "Explain what needs me"
- **THEN** the footer says so once, and nothing more is sent for it until the user changes the key, model or consent

#### Scenario: Provider busy
- **WHEN** the provider says it is busy or out of credit
- **THEN** nothing more is sent for 10 minutes, even if the popup is opened again

#### Scenario: Popup opening before the stored lines are read
- **WHEN** the popup opens and the stored lines have not been read yet
- **THEN** nothing is sent until they have, so no message is explained twice

# ai-assist Specification

## Purpose
TBD - created by archiving change add-ai-assist. Update Purpose after archive.
## Requirements
### Requirement: Assist is off until the user sets it up
Assist SHALL be off by default. It SHALL turn on only when the user picks a provider (OpenAI or Claude), saves an API key and gives consent for that provider. No assisted control SHALL appear while Assist is off.

#### Scenario: Fresh install
- **WHEN** a user opens the popup for the first time
- **THEN** Settings shows Assist as Off, and the search field, Peek and composer show no assisted actions

#### Scenario: Turning Assist on
- **WHEN** the user picks Claude, pastes a key and chooses Save
- **THEN** the card shows what is sent and to whom, Chrome asks for access to `api.anthropic.com`, and Assist turns on only if the user allows it

#### Scenario: Advice on the key
- **WHEN** the user picks a provider
- **THEN** the card recommends a key made just for Letterglance with a monthly spend limit, and links to that provider's key or workspace page

#### Scenario: Host permission refused
- **WHEN** the user declines Chrome's permission prompt
- **THEN** the key is not saved and Assist stays off

### Requirement: Consent names the provider and the data sent
Consent SHALL be recorded per provider, with a consent version. A provider SHALL receive no request without current consent. When the consent text changes, the user SHALL consent again before the next request.

#### Scenario: Switching provider
- **WHEN** the user switches from OpenAI to Claude
- **THEN** Claude receives no request until the user saves a Claude key and consents

#### Scenario: Consent text updated
- **WHEN** an update raises the consent version
- **THEN** assisted actions are hidden until the user confirms again in Settings

### Requirement: Requests happen only on a user action
Mail data SHALL go to a provider only after the user chooses Summarize or Suggest for a specific message. Search SHALL send only the text the user typed. The background worker, notifications, badge and list loading SHALL never call a provider.

#### Scenario: Opening a message
- **WHEN** the user opens a message in Peek with Assist on
- **THEN** no request goes to the provider until the user chooses Summarize or presses `Shift+S`

#### Scenario: Background check
- **WHEN** the background worker checks for new mail
- **THEN** it makes no request to `api.openai.com` or `api.anthropic.com`

### Requirement: Natural-language search
With Assist on, the user SHALL be able to turn a sentence into a Gmail query with an explicit action ("Ask" or `Cmd/Ctrl+Enter`). The generated query SHALL replace the search text, stay editable, and run. Plain `Enter` SHALL keep running a literal search.

#### Scenario: Asking
- **WHEN** the user types "stripe invoices from last month" and presses `Cmd+Enter`
- **THEN** the field shows a Gmail query such as `from:stripe subject:invoice after:2026/11/01 before:2026/12/01`, and the results for that query load

#### Scenario: Invalid model output
- **WHEN** the provider returns an empty query, more than one line or more than 300 characters
- **THEN** the search text stays as typed, and the footer says the search could not be understood

### Requirement: Message summary
With Assist on, Peek SHALL offer Summarize (`Shift+S`, since `S` is Snooze). It SHALL send the message's sender, subject and plain-text body without quoted history, and show the result above the body under a plain "Summary" label. If the body exceeds the input limit, the footer SHALL say the summary covers the first part.

#### Scenario: Summarizing
- **WHEN** the user presses `Shift+S` on an open message
- **THEN** the footer shows progress, and a short summary appears above the body

#### Scenario: Reopening in the same popup session
- **WHEN** the user returns to a message summarized earlier while the popup is still open
- **THEN** the summary shows again without a new request

### Requirement: Reply suggestions
With Assist on, the reply composer SHALL offer Suggest. It SHALL return up to three short replies. Choosing one SHALL fill the draft and send nothing. Sending SHALL keep the existing Undo window.

#### Scenario: Using a suggestion
- **WHEN** the user chooses Suggest and then picks a reply
- **THEN** the draft contains that text, the cursor is in the draft, and nothing is sent until the user sends it

### Requirement: No mail content on disk
Assist results and message text SHALL live only in popup memory and SHALL be discarded when the popup closes. The API key SHALL be stored only in `chrome.storage.local`, apart from settings, encrypted with a non-extractable AES-GCM key kept in the extension's IndexedDB. It SHALL never be synced, logged, stored in plain text or shown in full after saving.

#### Scenario: Closing the popup
- **WHEN** the popup closes after a summary was made
- **THEN** no summary, suggestion or message text remains in `chrome.storage.*` or `localStorage`

#### Scenario: Key at rest
- **WHEN** a user has saved an API key
- **THEN** `chrome.storage.local` holds only ciphertext for it, and the plain key appears nowhere on disk

#### Scenario: Vault lost
- **WHEN** the stored key can no longer be decrypted
- **THEN** the Assist record is removed and Settings offers setup again

#### Scenario: Removing the key
- **WHEN** the user chooses Remove key
- **THEN** the key and consent record are deleted, the provider's host permission is removed, and Assist turns off

### Requirement: Clear, quiet errors
Provider failures SHALL show one message in the footer status bar. Failures SHALL be told apart by the SDK's typed errors, not by matching error text. A failure SHALL never block reading, clearing or replying to mail.

#### Scenario: Wrong key
- **WHEN** the provider rejects the key
- **THEN** the footer says "API key not accepted", and Settings marks the key as needing attention

#### Scenario: Offline
- **WHEN** the user chooses Summarize while offline
- **THEN** the footer says Letterglance is offline, and Peek works as before

### Requirement: Web preview without network
The web preview SHALL use a mock Assistant that returns fixed results after a short delay. It SHALL make no request to any provider and SHALL accept any key.

#### Scenario: Demo
- **WHEN** someone turns Assist on in the web preview and summarizes a sample message
- **THEN** a sample summary appears, and the network shows no request to a provider


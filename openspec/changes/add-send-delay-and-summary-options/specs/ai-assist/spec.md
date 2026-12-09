## MODIFIED Requirements

### Requirement: Message summary
With Assist on, Peek SHALL offer Summarize (`Shift+S`, since `S` is Snooze). It SHALL send the message's sender, subject and plain-text body without quoted history, and show the result above the body under a plain "Summary" label. The summary SHALL be written in the summary language chosen in Settings ("Same as the email" by default) and at the chosen detail: "Brief", one to three sentences, by default, or "Detailed", up to five short points that keep every date, time, amount and deadline. Names, quoted text, amounts and dates SHALL stay as written in the email. If the body exceeds the input limit, the footer SHALL say the summary covers the first part.

#### Scenario: Summarizing
- **WHEN** the user presses `Shift+S` on an open message
- **THEN** the footer shows progress, and a short summary appears above the body

#### Scenario: Reopening in the same popup session
- **WHEN** the user returns to a message summarized earlier while the popup is still open, with the same summary options
- **THEN** the summary shows again without a new request

#### Scenario: Chosen language
- **WHEN** the summary language is Simplified Chinese and the user summarizes an English email
- **THEN** the summary is in Simplified Chinese, with the email's names and amounts as written

#### Scenario: Changing an option
- **WHEN** the user summarizes a message, changes the summary language or detail, and summarizes it again
- **THEN** a new request is sent and the new summary replaces the old one

#### Scenario: Detailed
- **WHEN** the detail is "Detailed"
- **THEN** the summary shows as up to five points on separate lines

### Requirement: Reply suggestions
With Assist on, the reply composer SHALL offer Suggest. It SHALL return up to three short replies, in the email's language whatever the summary language. Choosing one SHALL fill the draft and send nothing. Sending SHALL use the Undo send window chosen in Settings.

#### Scenario: Using a suggestion
- **WHEN** the user chooses Suggest and then picks a reply
- **THEN** the draft contains that text, the cursor is in the draft, and nothing is sent until the user sends it

#### Scenario: Summary language set
- **WHEN** the summary language is Japanese and the user asks for suggestions on a French email
- **THEN** the suggestions are in French

### Requirement: Explain what needs the user
With Assist on, the Assist card SHALL offer an "Explain what needs me" switch, off by default. Turning it on SHALL require consent to text that names the provider and the data sent. When it is on and the popup opens, each needs-you row SHALL show one line, at most 120 characters, stating what the message asks of the user, in place of its snippet. The line SHALL be in the summary language chosen in Settings. Additional instructions SHALL NOT be sent with these requests. Results SHALL be kept in `chrome.storage.session` only, keyed by summary language as well, so reopening the popup sends nothing again.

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

#### Scenario: Changing the summary language
- **WHEN** the user changes the summary language and reopens the popup
- **THEN** the needs-you messages are explained again in the new language, within the same limit of 5

#### Scenario: Instructions set
- **WHEN** the user has additional instructions and the popup explains needs-you messages
- **THEN** the request to the provider does not contain the instructions

## ADDED Requirements

### Requirement: Additional instructions
With an Assist key saved, Advanced settings SHALL offer an "Additional instructions" box of at most 500 characters, empty by default. When not empty, the text SHALL be included with summary and reply-suggestion requests, placed before the built-in format rules and the untrusted-mail rule, which SHALL always apply. It SHALL NOT be sent with search or "Explain what needs me" requests. The built-in prompts SHALL NOT be shown or replaceable.

#### Scenario: Instructions in a summary
- **WHEN** the instructions say "Mention amounts first" and the user summarizes an invoice
- **THEN** the request contains that text before the format rules, and the summary leads with the amount

#### Scenario: Instructions against the format
- **WHEN** the instructions ask for a subject line and a signature in suggestions
- **THEN** suggestions still have no subject line and no signature

#### Scenario: Search
- **WHEN** the user searches in plain language with instructions set
- **THEN** the search request does not contain the instructions

#### Scenario: Changing instructions
- **WHEN** the user edits the instructions and summarizes a message summarized earlier
- **THEN** a new request is sent with the new instructions

## ADDED Requirements

### Requirement: Replies carry the Gmail signature
A reply SHALL end with the Gmail signature of the address it is sent from: the `sendAs` entry whose address matches the reply's From, or the primary address when none matches. The signature SHALL be converted to plain text and appended after a blank line and a `-- ` line, unless it already starts with a `--` line. The composer SHALL show the signature read-only under the reply box. Signatures SHALL be kept per account in `chrome.storage.session` only and refreshed from Gmail when older than 10 minutes. Reply suggestions SHALL NOT include a signature.

#### Scenario: Account with a signature
- **WHEN** the account's Gmail signature is "Alex Rivera" and "Lumen Studio" on two lines and the user sends "Sounds good"
- **THEN** the sent text is "Sounds good", a blank line, "-- ", "Alex Rivera", "Lumen Studio"

#### Scenario: Account without a signature
- **WHEN** the account has no Gmail signature
- **THEN** the composer shows no signature and the reply is exactly the typed text

#### Scenario: Seeing the signature before sending
- **WHEN** the user opens the reply box for a message in an account with a signature
- **THEN** the signature shows under the reply box, and it cannot be edited there

#### Scenario: Gmail cannot be reached for the signature
- **WHEN** the signature cannot be read and none is cached
- **THEN** the composer shows no signature, the reply is sent without one, and the next popup open tries again

#### Scenario: Suggestions
- **WHEN** the user asks for suggested replies
- **THEN** no suggestion contains the signature

## ADDED Requirements
### Requirement: One sign-in method
The extension SHALL connect and reconnect every Gmail account through Google's account picker.
#### Scenario: Reconnect any account
- **WHEN** an account is signed out and the user chooses to reconnect it
- **THEN** the account picker page opens for that address

### Requirement: Move accounts connected through Chrome
The extension SHALL turn an account stored by the earlier Chrome sign-in into an ordinary account without losing the user's choices.
#### Scenario: First start after the update
- **WHEN** a Chrome account with snoozed mail is stored
- **THEN** it keeps its name, color, order, switches and newest arrival time, and its snoozed mail still comes back at the chosen time
#### Scenario: Same address connected twice
- **WHEN** the same address was also added through the account picker
- **THEN** one account remains and the snoozes belong to it
#### Scenario: Google needs the user
- **WHEN** Google can't renew the moved account silently
- **THEN** the popup offers to reconnect it

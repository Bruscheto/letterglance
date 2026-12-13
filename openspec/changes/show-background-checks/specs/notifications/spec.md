## ADDED Requirements
### Requirement: Say when an account is no longer checked
Letterglance SHALL notify the user once when an account's sign-in can't be renewed for about three minutes of checks in a row, and again only after the account has worked in between. A network failure SHALL NOT count.
#### Scenario: Sign-in ran out with the popup closed
- **WHEN** Google refuses to renew an account's sign-in in six background checks in a row
- **THEN** one notification says the account is signed out, and choosing it opens sign-in for that account

### Requirement: Check often, at a low cost
While Chrome is open, Letterglance SHALL check every connected account for new mail about every 30 seconds. An account that has stayed signed out SHALL be tried about every five minutes, and at once after the user signs in again.
#### Scenario: Update from a version with another interval
- **WHEN** Letterglance starts with an alarm from an earlier version
- **THEN** the alarm is replaced by one with the current interval

### Requirement: Background checks are visible
Settings SHALL show when mail was last checked in the background and let the user send a test notification.
#### Scenario: Test
- **WHEN** the user chooses to send a test
- **THEN** a notification appears the way new mail does

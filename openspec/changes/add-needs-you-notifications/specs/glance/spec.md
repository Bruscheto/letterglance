## ADDED Requirements

### Requirement: Notifications follow the glance
The Notifications setting SHALL offer "Needs you", "All mail", "From people" and "Off". With "Needs you", the background worker SHALL notify about a new message only when the glance rule says it needs the user, using the same per-sender choices as the badge. The open popup's new-mail chime SHALL use the same filter. Quiet hours and each account's Notify switch SHALL apply before the filter. A message SHALL chime at most once, whether the popup or the worker notices it first. When a sender's history could not be looked up, a direct message from a person SHALL notify rather than be dropped.

#### Scenario: Mail from a correspondent
- **WHEN** the setting is "Needs you" and Priya, whom the user has written to before, sends a message addressed to the user
- **THEN** a notification shows Priya's message and the chime plays once

#### Scenario: Direct mail from a stranger
- **WHEN** the setting is "Needs you" and a person the user never wrote to sends a direct message that Gmail did not mark important
- **THEN** no notification fires and no chime plays, and the message still counts in "From people" mode

#### Scenario: A sender the user pinned
- **WHEN** the setting is "Needs you" and an automated sender the user marked "Always show" sends mail
- **THEN** it notifies

#### Scenario: Quiet hours
- **WHEN** the setting is "Needs you", quiet hours are on, and a needs-you message arrives inside the window
- **THEN** no notification fires and the badge still counts it

#### Scenario: The popup is open
- **WHEN** a needs-you message arrives while the popup is open and the sender's history is still being looked up
- **THEN** the popup waits for the lookup, chimes once if the message needs the user, and the worker's later notification for it is silent

#### Scenario: Sender lookup fails
- **WHEN** the setting is "Needs you" and the sender lookup fails for a direct message from a person
- **THEN** the message notifies

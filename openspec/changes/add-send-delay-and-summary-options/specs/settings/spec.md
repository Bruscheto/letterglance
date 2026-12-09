## ADDED Requirements

### Requirement: Advanced section
Settings SHALL end with one folded group titled "Advanced", folded each time Settings opens and opened with a click, Enter or Space. It SHALL hold the Undo send window and, when an Assist key is saved, the Assist model, summary detail and additional instructions. Options most people use SHALL stay outside it.

#### Scenario: Opening Settings
- **WHEN** the user opens Settings
- **THEN** the Advanced group is folded and its options are not shown

#### Scenario: Without Assist
- **WHEN** no Assist key is saved and the user opens Advanced
- **THEN** it shows only the Undo send window

#### Scenario: With Assist
- **WHEN** an Assist key is saved and the user opens Advanced
- **THEN** it shows Undo send, Model, Summary detail and Additional instructions, in that order

#### Scenario: Popup size
- **WHEN** Advanced is open at any popup size
- **THEN** the popup stays within 600 pixels high and Settings scrolls

### Requirement: Settings values are validated when read
Stored settings SHALL be checked when read. An unknown value SHALL fall back to its default. Additional instructions SHALL be trimmed, stripped of control characters other than line breaks, and limited to 500 characters.

#### Scenario: Unknown stored value
- **WHEN** the stored Undo send window is 7
- **THEN** the popup and the worker use 5 seconds

#### Scenario: Over-long instructions
- **WHEN** 600 characters of instructions are stored
- **THEN** only the first 500 are used and shown

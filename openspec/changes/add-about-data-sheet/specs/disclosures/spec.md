## ADDED Requirements

### Requirement: Consent is given in a confirmation sheet
Turning on Assist, agreeing again after a consent update, and turning on "Explain what needs me" SHALL open a confirmation sheet that shows the full consent text for that feature, naming the provider and the data sent. The feature SHALL turn on only from the sheet's "Agree and turn on" button. Cancel, Esc or a click outside SHALL close the sheet and leave the feature off. Turning a feature off SHALL need no sheet.

#### Scenario: Turning Assist on
- **WHEN** the user picks Claude, types a key and chooses Turn on
- **THEN** a sheet shows what Summarize, Suggest and search send to Claude and how the key is kept, and nothing is saved or sent until the user chooses Agree and turn on

#### Scenario: Cancelling
- **WHEN** the consent sheet is open and the user presses Esc
- **THEN** the sheet closes, Assist stays off and the typed key stays in the field

#### Scenario: Checking the key
- **WHEN** the user agrees and the key check fails
- **THEN** the sheet stays open and shows why, and Assist stays off

#### Scenario: Explain what needs me
- **WHEN** the user turns on the "Explain what needs me" switch
- **THEN** a sheet shows what is sent each time the popup opens, the switch stays off, and it turns on only if the user agrees

#### Scenario: Turning Explain off
- **WHEN** the user turns the switch off
- **THEN** it turns off at once, without a sheet

### Requirement: About your data sheet
Settings SHALL offer an "About your data" sheet, opened from a row at the end of Settings and from a "What's sent" link in the Assist card. It SHALL say what Letterglance reads, where mail goes, what is kept on the device, and, for the user's current Assist setup, what each feature sends and to which provider. It SHALL describe Assist as off and sending nothing when no key is saved.

#### Scenario: Without Assist
- **WHEN** no Assist key is saved and the user opens About your data
- **THEN** the sheet says what Letterglance reads and keeps, and that Assist is off and sends nothing

#### Scenario: With Assist and Explain on
- **WHEN** an OpenAI key is saved, Explain what needs me is on, and the user chooses What's sent
- **THEN** the sheet names OpenAI and says what Summarize, Suggest, search and Explain send, including the limit of 5 messages

#### Scenario: Popup size
- **WHEN** the sheet is open at any popup size
- **THEN** the popup stays within 600 pixels and the sheet scrolls

### Requirement: Settings help lives behind info icons
Help text for a Settings control SHALL be shown in a tooltip from an info icon at the right of the control's label, on hover or keyboard focus, and SHALL NOT be shown on the card. Errors, warnings and advice that holds a link SHALL stay on the card. Tooltips SHALL hold plain text only. Disclosures SHALL NOT be repeated in Settings cards once consent is given; they SHALL be in the About your data sheet.

#### Scenario: Popup size help
- **WHEN** the user points at the info icon beside Popup size
- **THEN** a tooltip says that sizes scale text and controls and that + or − work anywhere, and no help line shows under the control otherwise

#### Scenario: Keyboard
- **WHEN** the user tabs to an info icon
- **THEN** its tooltip shows, a screen reader reads it as the icon's description, and Esc hides it

#### Scenario: Assist card after setup
- **WHEN** Assist is on
- **THEN** the card shows the provider and key ending, the summary language and the Explain switch with info icons, What's sent and Remove, and no consent paragraph

#### Scenario: End of Settings
- **WHEN** the user scrolls to the end of Settings
- **THEN** an About your data row appears above the credits, and the privacy paragraph is gone

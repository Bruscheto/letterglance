## MODIFIED Requirements

### Requirement: Consent names the provider and the data sent
Consent SHALL be recorded per provider, with a consent version. It SHALL be given in a confirmation sheet that shows the full consent text, naming the provider and the data sent, at the moment of agreeing. A provider SHALL receive no request without current consent. When the consent text changes, the user SHALL consent again, in the same sheet, before the next request. The Assist card SHALL NOT repeat the consent text once consent is given; it SHALL link to the About your data sheet instead.

#### Scenario: Switching provider
- **WHEN** the user switches from OpenAI to Claude
- **THEN** Claude receives no request until the user saves a Claude key and agrees in the consent sheet

#### Scenario: Consent text updated
- **WHEN** an update raises the consent version
- **THEN** assisted actions are hidden until the user chooses Agree and turn on in Settings and confirms in the consent sheet

#### Scenario: Looking it up later
- **WHEN** Assist is on and the user chooses What's sent in the Assist card
- **THEN** the About your data sheet shows what is sent to the current provider

## ADDED Requirements
### Requirement: Account isolation
The popup SHALL keep message actions and cached data separate for each account.
#### Scenario: Shared identifier
- **WHEN** two accounts return the same message ID
- **THEN** opening, starring, snoozing or marking one seen leaves the other unchanged

### Requirement: Cache lifetime
The popup SHALL bound search history and discard completed requests and removed account data.
#### Scenario: Account removed during a load
- **WHEN** a pending read completes after its account was removed
- **THEN** it cannot restore that account to the popup caches

### Requirement: Coordinated reads
The popup SHALL prevent older inbox requests from overwriting newer results.
#### Scenario: Concurrent refresh
- **WHEN** refresh overlaps another refresh or pagination
- **THEN** the resulting snapshot preserves the latest requested page size

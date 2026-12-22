## ADDED Requirements

### Requirement: Review masked Production root metadata
The source check SHALL require the approved Worker destination and exact expected shared key set before reporting visible edit time.

#### Scenario: A relevant edit follows the last successful job
- **WHEN** a valid visible shared entry has a later update time
- **THEN** report that edit separately from the last successful sync without claiming delivery

#### Scenario: Scope or metadata is uncertain
- **WHEN** a destination mismatches, a row is unmasked or a name or timestamp is missing
- **THEN** return only unverified and never retrieve values or retry with broader access

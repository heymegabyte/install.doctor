## ADDED Requirements

### Requirement: Portable renewal calendar
The renewal signer SHALL derive the same UTC day using supported GNU and BSD date tools regardless of the host operating system.

#### Scenario: Different date implementation
- **WHEN** a supported implementation precedes the native utility in PATH
- **THEN** the release identifier contains the same UTC calendar day as the nominal Unix timestamp

#### Scenario: Failed conversion
- **WHEN** a selected implementation fails to convert the target timestamp or returns a malformed day
- **THEN** processing stops without accepting an alternate date or signing the result

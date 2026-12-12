# installer-engine-session-terminal Specification

## Purpose
Keep Session journal and terminal controller source covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Session journal and terminal controller source pass strict typed lint

Both Installer Engine modules SHALL pass the shared strict typed lint profile and preserve their session journal and terminal input contracts.

#### Scenario: Process session events and terminal input

- **WHEN** the session journal validates ordered evidence or the terminal controller processes interactive input
- **THEN** event format, ordering, terminal outcome validation, and Unicode filter behavior follow the existing contracts.

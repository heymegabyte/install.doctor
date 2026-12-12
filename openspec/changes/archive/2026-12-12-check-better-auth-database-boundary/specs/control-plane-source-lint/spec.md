## ADDED Requirements

### Requirement: Check the Better Auth options source
The Control Plane SHALL apply the shared strict typed lint profile to its Better Auth options factory.

#### Scenario: Worker and migration fixture construct options
- **WHEN** the Worker supplies D1 or the parity fixture supplies Node SQLite
- **THEN** preserve the database value through a typed boundary and validate the resulting options

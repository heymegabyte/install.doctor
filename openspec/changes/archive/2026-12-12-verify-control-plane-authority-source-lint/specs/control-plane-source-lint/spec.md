## ADDED Requirements

### Requirement: Check the verified Control Plane authority modules

The standard strict typed gate SHALL cover the repaired authority
modules without source exceptions.

#### Scenario: Verify authority and release behavior

- **WHEN** the Control Plane package suite runs
- **THEN** the repaired module paths pass strict typed lint and the package behavior checks pass.

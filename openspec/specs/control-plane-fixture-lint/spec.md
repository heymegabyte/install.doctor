# control-plane-fixture-lint Specification

## Purpose
Keep all Control Plane test fixtures and helpers under the normal strict typed lint gate.

## Requirements

### Requirement: Check new Control Plane fixtures by default

The test lint command SHALL check fixtures under the Control Plane test directory without migration exceptions.

#### Scenario: A new fixture contains an ignored promise

- **WHEN** the test lint command runs with a new fixture that ignores a promise
- **THEN** the command reports the issue and fails

### Requirement: Complete Control Plane test fixture lint coverage
The Control Plane test lint command SHALL check every tracked JavaScript test and helper under the Control Plane test directory with the shared strict typed configuration.

#### Scenario: Enumerate the enforced lint scope
- **WHEN** the normal fixture lint gate runs
- **THEN** its checked file set includes all tracked Control Plane JavaScript test and helper files
- **AND** no fixture migration exceptions are configured

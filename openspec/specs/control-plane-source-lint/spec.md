# control-plane-source-lint Specification

## Purpose
Keep verified production modules inside the standard Control Plane strict lint gate.

## Requirements

### Requirement: Prevent regressions in the verified Control Plane source batch

The Control Plane source lint gate SHALL check the repaired broker,
authentication, environment and release modules using the same strict typed profile.

#### Scenario: Verify the repaired source batch

- **WHEN** the normal Control Plane source lint runs
- **THEN** each repaired module is included and has no migration exception.

### Requirement: Check the verified Control Plane authority modules

The standard strict typed gate SHALL cover the repaired authority
modules without source exceptions.

#### Scenario: Verify authority and release behavior

- **WHEN** the Control Plane package suite runs
- **THEN** the repaired module paths pass strict typed lint and the package behavior checks pass.

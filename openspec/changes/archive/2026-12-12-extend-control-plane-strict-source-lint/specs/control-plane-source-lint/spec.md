# Control Plane verified source lint

## Purpose

Keep verified production modules inside the standard Control Plane strict lint gate.

## ADDED Requirements

### Requirement: Prevent regressions in the verified Control Plane source batch

The Control Plane source lint gate SHALL check the repaired broker,
authentication, environment and release modules using the same strict typed profile.

#### Scenario: Verify the repaired source batch

- **WHEN** the normal Control Plane source lint runs
- **THEN** each repaired module is included and has no migration exception.

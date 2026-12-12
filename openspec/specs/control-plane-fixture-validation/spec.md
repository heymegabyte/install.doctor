# control-plane-fixture-validation Specification

## Purpose
Keep Control Plane composition and Desktop Tools release fixtures covered by the standard typed lint and compiler checks.

## Requirements

### Requirement: Composition fixtures satisfy the strict typed lint profile

The Control Plane Debian native and disposable product composition fixtures SHALL pass the shared strict typed lint profile and retain their existing runtime assertions.

#### Scenario: Verify local composition boundaries

- **WHEN** a contributor runs strict lint and the two composition suites on Node 24.22.2
- **THEN** both suites produce zero lint findings and execute the existing runtime assertions with local fixtures.

### Requirement: Desktop Tools release tests satisfy the shared strict lint profile

The Control Plane Desktop Tools release builder, channel, and publication suites SHALL pass the repository's shared strict typed lint profile and retain their existing runtime assertions.

#### Scenario: Validate signed release fixtures locally

- **WHEN** a contributor runs strict lint and the focused Desktop Tools release suites
- **THEN** the three suites produce zero lint findings and their runtime checks execute using disposable release files and in-memory storage.

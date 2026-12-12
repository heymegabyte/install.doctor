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

### Requirement: Check the Better Auth options source
The Control Plane SHALL apply the shared strict typed lint profile to its Better Auth options factory.

#### Scenario: Worker and migration fixture construct options
- **WHEN** the Worker supplies D1 or the parity fixture supplies Node SQLite
- **THEN** preserve the database value through a typed boundary and validate the resulting options

### Requirement: Check the immutable release routes
The Control Plane SHALL apply the shared strict source lint profile to the immutable release artifact and public evidence routes.

#### Scenario: A release route is defined
- **WHEN** the Worker mounts the release artifact and evidence routes
- **THEN** check their source with strict lint and verify the existing HTTP contracts through the normal Worker entrypoint

### Requirement: Check stateless blueprint routes
The Control Plane SHALL apply strict source lint to the blueprint validation, export, import and diff routes.

#### Scenario: Round-trip a valid blueprint through the Worker
- **WHEN** a caller exports and imports a valid blueprint
- **THEN** preserve the canonical data, digest and existing HTTP route contract

### Requirement: Check the shared persisted blueprint preview
The Control Plane SHALL apply strict source lint to the shared persisted blueprint preview and type its database result and HTTP status.

#### Scenario: Preview is based on a stale revision
- **WHEN** an authorized caller supplies an expected revision different from the stored blueprint
- **THEN** return the existing conflict response without mutating the stored blueprint

#### Scenario: Stored and observed member objects differ only in key order
- **WHEN** Markdown serialization reorders object keys without changing blueprint values
- **THEN** the preview does not report spurious machine or service changes

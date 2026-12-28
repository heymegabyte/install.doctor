## Purpose

Make reviewed renderer and OpenSpec verification guides available to Legion clients without replacing the existing release or granting tool permissions.

## ADDED Requirements

### Requirement: Select a reviewed Legion guide release

The installer SHALL keep the existing default release identity and links. With an explicit guides selector it SHALL register only the two reviewed json-render guides and the OpenSpec verification guide. It SHALL use a separate receipt under the shared operator lock.

#### Scenario: Install both releases independently
- **WHEN** the original release has been verified and the operator applies the reviewed guides twice
- **THEN** the first operation registers six links into three pinned directories
- **AND** the second changes nothing while the original registration remains verifiable

#### Scenario: Preserve an occupied name
- **WHEN** an unowned destination or conflicting client slot already exists
- **THEN** application fails before creating a receipt or changing any link

#### Scenario: Refuse modified contents
- **WHEN** a pinned Markdown file, the selected inventory, receipt or recorded link changes unexpectedly
- **THEN** the installer reports failure without overwriting the conflicting object

### Requirement: Independent recovery

The operator SHALL be able to reconcile or roll back an interrupted guides release without changing earlier registrations or unrelated user files.

#### Scenario: Recover a partial registration
- **WHEN** a valid guides receipt exists and one of its links is absent
- **THEN** reapplying the release creates only the missing link

#### Scenario: Reject foreign receipt aliases
- **WHEN** a receipt also has a hard link in a different release's staging namespace
- **THEN** the installer refuses to treat it as an interrupted publication

#### Scenario: Reverse only one release
- **WHEN** the operator rolls back a verified guides release
- **THEN** only its exact links and receipt are removed
- **AND** the original release and the staged payloads remain available

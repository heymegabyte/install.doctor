## ADDED Requirements

### Requirement: Limit activation to reviewed files

The installer SHALL use only the pinned Legion operator, selected distribution, verified launcher and two authorized files. The default action SHALL be a check.

#### Scenario: Verification fails

- **WHEN** any owner, path or digest differs
- **THEN** the launcher exits without running the controller or modifying any live file

#### Scenario: Exact release

- **WHEN** the preflight passes and the approved release is selected
- **THEN** exactly two application files are mounted read-only for the single existing service

### Requirement: Keep rollback independent

The service release SHALL preserve the previous launch command and original package.

#### Scenario: A failed release

- **WHEN** the operator withdraws the reviewed override in an idle window
- **THEN** the original launch path and package remain available without restaging

## ADDED Requirements

### Requirement: Activate only the reviewed local skill bundle

The Legion operator SHALL verify each authorized file and each pre-existing destination before creating registration links. The operator SHALL preserve unrelated skills, agent configuration and MCP policies.

#### Scenario: Publish and check the same release twice

- **WHEN** the pinned files and existing profiles are valid
- **THEN** repeated publication produces a single registration per target
- **AND** new OpenCode sessions can discover the website and application skills without duplicate names

#### Scenario: A destination belongs to another installer

- **WHEN** an existing directory or unrecognized link occupies one of the three paths
- **THEN** publication fails without replacing that registration or mutating the other paths

#### Scenario: A process ends after the first link

- **WHEN** the recorded release is intact and the operator reruns the guarded command
- **THEN** missing links can be added without replacing existing links
- **AND** rollback removes only authorized links after confirming the current receipt and target digests

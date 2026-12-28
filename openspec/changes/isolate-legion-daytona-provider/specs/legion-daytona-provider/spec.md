## Purpose

Let the operator switch one native sandbox provider without changing the trust boundary, plugin identity or runtime dependencies of other workers.

## ADDED Requirements

### Requirement: Qualify and exchange the isolated provider

The operator SHALL preserve rollback material, authenticate downloads, compare the locked installation, retain strict TLS and prevent a package switch while the affected plugin has active work.

#### Scenario: A sibling implementation changed

- **WHEN** a package outside the provider would resolve differently
- **THEN** the switch is refused before any live file changes

#### Scenario: A transition is interrupted

- **WHEN** the two exact file sets contain a partially applied change and the provider is disabled and idle
- **THEN** a second operator invocation can complete or reverse the transition without losing any original file

#### Scenario: The registered runtime reloads

- **WHEN** Paperclip enables the qualified plugin
- **THEN** its original ID, capability list and trusted CA remain intact
- **AND** the registered driver exposes hard lifetimes and creation operation version one

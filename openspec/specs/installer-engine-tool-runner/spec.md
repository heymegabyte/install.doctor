# installer-engine-tool-runner Specification

## Purpose
Keep Process runner and typed tool adapter sources covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Process runner and typed tool adapter sources pass strict typed lint

Both modules SHALL pass the shared strict typed lint profile while preserving process cleanup, output redaction, and typed tool validation.

#### Scenario: Settle process and desktop tool operations

- **WHEN** a process exits, times out, or is cancelled, or a desktop tool validates an invocation
- **THEN** process settlement, output handling, and asynchronous tool results follow the existing contracts.

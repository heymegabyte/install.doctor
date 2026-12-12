# installer-engine-credential-rotation Specification

## Purpose
Keep Credential rotation planning covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Credential rotation planning passes strict typed lint

The credential rotation planner SHALL pass the standard Installer Engine strict source lint gate.

#### Scenario: Evaluate a rotation plan

- **WHEN** Installer Engine validates a timestamp in a rotation plan or its evidence
- **THEN** timestamp validation and credential lifecycle decisions follow the established contracts.

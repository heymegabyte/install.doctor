# installer-engine-device-approval Specification

## Purpose
Keep Device approval covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Device approval passes strict typed lint

The device approval module SHALL pass the standard Installer Engine strict source lint gate.

#### Scenario: Validate approval before grant publication

- **WHEN** the broker store checks a candidate approval
- **THEN** digest comparison and promise rejection follow the existing contracts.

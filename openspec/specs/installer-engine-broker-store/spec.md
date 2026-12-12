# installer-engine-broker-store Specification

## Purpose
Keep Broker storage covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Broker storage passes strict typed lint

The broker storage module SHALL pass the standard Installer Engine strict source lint gate.

#### Scenario: Persist or retire broker authority

- **WHEN** Installer Engine writes, reads, or retires an approved grant and its authority
- **THEN** protected file access, nonce handling, and retirement follow the established contracts.

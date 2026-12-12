# installer-engine-offline-authority Specification

## Purpose
Keep Offline authority source covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Offline authority source passes strict typed lint

Offline authority validation SHALL pass the standard Installer Engine strict source lint gate.

#### Scenario: Verify a signing request or independent promotion evidence

- **WHEN** Installer Engine parses offline authority inputs
- **THEN** collection ordering, canonical digest inputs, and CI authority bindings follow the established contracts.

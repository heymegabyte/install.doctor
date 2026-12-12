# installer-engine-broker-worker Specification

## Purpose
Keep Broker worker source covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Broker worker source passes strict typed lint

The broker worker SHALL pass the standard Installer Engine strict source lint gate.

#### Scenario: Validate a worker invocation

- **WHEN** the worker receives or resolves privileged execution inputs
- **THEN** input bounds, authority bindings, and receipt handling follow the established contracts.

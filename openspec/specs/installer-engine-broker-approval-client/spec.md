# installer-engine-broker-approval-client Specification

## Purpose
Keep Broker approval client modules covered by the Installer Engine's strict typed lint checks without weakening the package's behavioral tests.

## Requirements

### Requirement: Broker approval client modules pass strict typed lint

The broker approval orchestrator and transport SHALL pass the standard Installer Engine strict source lint gate.

#### Scenario: Request and poll for broker approval

- **WHEN** Installer Engine requests or polls for broker approval
- **THEN** polling bounds, request validation, response size limits, and diagnostics follow the existing contracts.

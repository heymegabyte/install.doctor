## ADDED Requirements

### Requirement: Check stateless blueprint routes
The Control Plane SHALL apply strict source lint to the blueprint validation, export, import and diff routes.

#### Scenario: Round-trip a valid blueprint through the Worker
- **WHEN** a caller exports and imports a valid blueprint
- **THEN** preserve the canonical data, digest and existing HTTP route contract

## ADDED Requirements

### Requirement: Exact Google credential scope

The host credential procedure SHALL verify the reviewed project and service
account identities before provisioning access and emit value-free evidence.

#### Scenario: Provider returns a different identity

- **WHEN** the provider returns a project or service account outside the reviewed scope
- **THEN** preflight fails and no credential is provisioned

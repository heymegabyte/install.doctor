## ADDED Requirements

### Requirement: Honor failure or continuation on audited records
The Worker reader SHALL reject explicit failure or incomplete evidence on each record used to identify the destination or count visible masked entries, even inside a successful envelope.

#### Scenario: An audited record contradicts its envelope
- **WHEN** any reviewed project, environment, sync, folder, connection, destination, options or masked secret record reports failure or continuation
- **THEN** return only an unverified result and make no subsequent request

#### Scenario: Unrelated metadata uses similar field names
- **WHEN** the reviewed records pass and unrelated dictionaries or messages contain words associated with failure
- **THEN** preserve the existing redacted success result without exposing those fields

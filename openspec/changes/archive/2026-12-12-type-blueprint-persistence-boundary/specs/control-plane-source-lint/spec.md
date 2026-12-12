## ADDED Requirements

### Requirement: Check the shared persisted blueprint preview
The Control Plane SHALL apply strict source lint to the shared persisted blueprint preview and type its database result and HTTP status.

#### Scenario: Preview is based on a stale revision
- **WHEN** an authorized caller supplies an expected revision different from the stored blueprint
- **THEN** return the existing conflict response without mutating the stored blueprint

#### Scenario: Stored and observed member objects differ only in key order
- **WHEN** Markdown serialization reorders object keys without changing blueprint values
- **THEN** the preview does not report spurious machine or service changes

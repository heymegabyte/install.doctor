## ADDED Requirements

### Requirement: Preserve existing Linux settings exports
The Linux settings backup command SHALL create a recoverable owner-private copy before refreshing existing settings exports.

#### Scenario: Backup copy fails
- **WHEN** the existing directory cannot be copied
- **THEN** the helper exits before invoking dconf or replacing an export

#### Scenario: Settings dump fails
- **WHEN** dconf fails while exporting a namespace
- **THEN** the prior export and its recovery copy remain readable

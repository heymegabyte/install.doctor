## ADDED Requirements
### Requirement: Optional Stably Orca cask
The catalog SHALL expose Stably Orca as an explicit macOS cask with a distinct launcher.
#### Scenario: Default provisioning
- **WHEN** the default package set is selected
- **THEN** Stably Orca is excluded
#### Scenario: Named recovery
- **WHEN** a Mac operator explicitly selects stably-orca
- **THEN** the only recipe is stablyai/orca/orca and the desktop launcher does not shadow the orca CLI

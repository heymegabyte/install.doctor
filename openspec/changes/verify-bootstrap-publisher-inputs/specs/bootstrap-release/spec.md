## ADDED Requirements

### Requirement: Complete legacy bootstrap publication tools
Production, activation and renewal SHALL assemble the publisher with its runtime dependencies and select only an enrolled legacy signer before uploading the tool artifact.

#### Scenario: Valid selection
- **WHEN** the legacy signer and a desktop signer have the same identifier
- **THEN** the tools contain only the selected legacy public key and the CLI loads from the artifact

#### Scenario: Invalid input
- **WHEN** a necessary module or the enrolled legacy signer is absent or the product identity differs
- **THEN** assembly or preflight stops before upload without falling back to a different signer

#### Scenario: Clean source tree
- **WHEN** the production job starts without any control-plane dependencies
- **THEN** it installs the locked runtime dependencies before rendering the unsigned launcher

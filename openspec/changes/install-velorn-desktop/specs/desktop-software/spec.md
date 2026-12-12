# Desktop software

## ADDED Requirements

### Requirement: Verified Velorn desktop distribution

Install Doctor SHALL install the verified upstream Velorn release on eligible Standard and Full desktop profiles for Linux x64 and macOS x64 and arm64.

#### Scenario: Supported desktop installation and repeat

- **WHEN** an eligible user provisions a supported desktop
- **THEN** the installer verifies the pinned artifact, installs Velorn in a user-owned location, and exposes an ordinary application launcher
- **AND** provisioning the same version again preserves the verified application without repeating the download

#### Scenario: Excluded profile or unsupported architecture

- **WHEN** the target is headless, a server, restricted by policy, or lacks a supported release asset
- **THEN** the installer records the applicable exclusion without downloading Velorn

#### Scenario: Failed verification or activation

- **WHEN** the download, signature, or staged activation fails
- **THEN** the installer leaves the previous usable version available and records the failure

## ADDED Requirements

### Requirement: Use the upstream hiSHtory directory contract

The workstation shell profile SHALL use a home-relative hiSHtory path when XDG configuration is under the user's home and SHALL preserve existing legacy history.

#### Scenario: Recognize configured history without enrollment

- **WHEN** an existing database is present at an explicit relative hiSHtory path, home-relative XDG location, or legacy default
- **THEN** provisioning recognizes the existing database without reading the sync key or invoking enrollment

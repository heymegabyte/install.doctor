## ADDED Requirements

### Requirement: Check the immutable release routes
The Control Plane SHALL apply the shared strict source lint profile to the immutable release artifact and public evidence routes.

#### Scenario: A release route is defined
- **WHEN** the Worker mounts the release artifact and evidence routes
- **THEN** check their source with strict lint and verify the existing HTTP contracts through the normal Worker entrypoint

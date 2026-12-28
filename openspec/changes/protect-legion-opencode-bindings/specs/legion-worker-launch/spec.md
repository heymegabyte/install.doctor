## ADDED Requirements

### Requirement: Reference-only local execution

The controller SHALL launch local OpenCode only from a verified host profile for the bound company and agent. It SHALL resolve the gateway value at runtime and preserve gate decisions.

#### Scenario: Wrong launch scope

- **WHEN** a run is missing a valid identity or the immutable profile has changed
- **THEN** the launcher stops before accessing a secret or starting a worker.

#### Scenario: Trusted launch

- **WHEN** an authorized controller run matches and the protected broker resolves
- **THEN** the process receives the designated key in memory, passes arguments unchanged and logs no key or provider response.

#### Scenario: Rollback

- **WHEN** a pilot fails verification
- **THEN** the owner holds it and retains the masked revision metadata for repair without restoring inline credentials.

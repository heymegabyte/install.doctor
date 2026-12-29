## ADDED Requirements

### Requirement: Scoped public group Access credentials

The managed proxy SHALL attach its optional public-group machine pair only to the canonical HTTPS Nexus npm-group and pypi-group routes.

#### Scenario: Redirect or unavailable Nexus

- **WHEN** a request with public-group credentials encounters a redirect or Nexus is unavailable
- **THEN** the proxy refuses to follow the credentialed request
- **AND** any allowed public fallback sends no Access headers

#### Scenario: Separate private and public credential purpose

- **WHEN** a request targets private hosted npm or another repository
- **THEN** the proxy does not attach the public-group pair
- **AND** private npm retains its dedicated edge and native repository authentication

#### Scenario: APT retains its separate machine identity

- **WHEN** the managed proxy is reprovisioned on Legion
- **THEN** the APT Access pair remains scoped to the canonical HTTPS Nexus Ubuntu and security repository dists and pool paths without query strings
- **AND** an interactive Cloudflare login response is treated as an authentication failure

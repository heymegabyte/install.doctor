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

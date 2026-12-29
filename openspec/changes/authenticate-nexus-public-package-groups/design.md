# Design

**Architect:** codex
**Architect Role:** assigned

Read the optional systemd credential pair named `nexus-public-access-client-id` and `nexus-public-access-client-secret` at request time. Send it only to the exact HTTPS Nexus origin on npm-group or pypi-group paths. A request carrying credentials must refuse redirects. Public upstream fallback uses separate requests with no machine headers. Keep the private npm credentials and Nexus native authorization separate. This change consumes enrolled secrets. Cloudflare policy, issuance, rotation and the scoped Infisical binding stay with their existing owners.

# Authenticate the Nexus public package groups

**Architect:** codex
**Architect Role:** assigned

Legion's managed npm and Python clients can fall back to the public upstream when Nexus requires Cloudflare Access. Add optional public-group machine credentials to the existing adapter so these clients can use Nexus once enrolled.

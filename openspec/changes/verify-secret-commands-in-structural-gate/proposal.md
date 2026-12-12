# Recognize the Infisical verification commands in the structural gate

**Architect:** Codex

**Architect Role:** assigned

The Linux repository structural job rejects the supported Infisical and MCP verification
commands as retired Taskfile callers. Allow these commands only at their
canonical executable entry points. Keep the retired caller checks active.
Verify against the committed root manifest and run the no-secret verifier
fixtures.

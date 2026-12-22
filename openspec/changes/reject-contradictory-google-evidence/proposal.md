**Architect:** Codex

**Architect Role:** assigned

## Why

An offline zero-exit gcloud fixture returned matching identities alongside explicit errors. The previous checker reported a verified operator scope and a direct federation match. The same happened for a policy with a continuation marker. Ambiguous metadata cannot establish the reviewed scope.

## What Changes

- Reject explicit failure or incomplete results wherever they occur in the projected Google CLI response.
- Exercise operator and resource reads, late drift checks, redaction and independent file and stdin execution.
- Preserve the existing metadata-only authority, read sequence and safe partial outcomes. No changes to credentials, provider state, job execution or login.

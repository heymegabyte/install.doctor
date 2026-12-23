**Architect:** Codex

**Architect Role:** assigned

## Why

The approved production Worker sync uses the environment root. The existing Infisical workload check requires a named folder and a separate workload grant. An operator cannot use that test to verify the native sync. The dashboard also displays a localized timestamp.

## What Changes

Add an independent read-only check of an existing Cloudflare Workers sync against reviewed identifiers. Require one production root, encrypted variables, explicit scope controls and a successful dated provider receipt. Keep login, workload grants, secret values, write requests, retries and scheduler changes outside this operation.

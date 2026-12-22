# Reject contradictory Infisical metadata

**Architect:** Codex

**Architect Role:** assigned

## Why

The December 22 offline replay at 19506091 returned a visible source observation for all 15 variants of a failed or partial HTTP 200. Scope aliases and ambiguous Production environments could also pass. This can turn a failed read into evidence for the wrong destination.

## What Changes

Require a direct, complete response with consistent identity on each of the three reads. Stop immediately on uncertainty. Keep evidence redacted and preserve the independent sync and masked source results.

# Distinguish a timed-out local Google read

**Architect:** Codex
**Architect Role:** assigned

## Why

A real 15-second child timeout, malformed response and denial produce the same unverified record. An operator cannot attribute that record to an expired login.

## What Changes

Allow the scoped reader to report which local command timed out when the caller requests it. Preserve the unverified verdict, ordinary output, federation mode and read limits.

## Impact

Only the existing checker and operator test harness change. No authentication, provider write, configuration change, retry or new command.

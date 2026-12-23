**Architect:** Codex

**Architect Role:** assigned

## Why

The Google preflight accepts a rounded numeric provider ID matching a different reviewed decimal string. A synthetic service-account fixture reproduced an incorrect verified result. Exact identity matching is required before access decisions.

## What Changes

Reject lossy project, parent and service-account identifiers in scope plans and metadata. Preserve exact decimal strings and safe integer input. Limit the change to the local preflight and synthetic fixtures. No grant or deployment is included.

The SDK also permits omitted disabled metadata. Accept omission or boolean false. Reject other values because the current checker verifies malformed status strings.

A one-element project ID array passed the previous regular expression through implicit conversion and triggered the synthetic CLI. Require strings for project IDs and email addresses before metadata checks. Exercise missing and malformed provider responses offline.

## Installed CLI behavior

The synthetic Google CLI did not model the account override. With an isolated configuration and network disabled, the installed Google CLI reported the requested account in place of the configured one. A separate defect allows JSON fractions to round into safe integers. Verify the untouched active account before provider reads and preserve the decimal representation of numeric identity fields before coercion.

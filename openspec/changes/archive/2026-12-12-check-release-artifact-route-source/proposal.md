# Check the release artifact route source

**Architect:** codex

**Architect Role:** assigned

## Why

The immutable release serving and public evidence routes are currently
covered only by the Worker entrypoint's strict-lint exception.

## What Changes

Move the existing route pair into its own module so it receives strict
typed lint. Preserve the route order, host policy, read sequence and
cache behavior.

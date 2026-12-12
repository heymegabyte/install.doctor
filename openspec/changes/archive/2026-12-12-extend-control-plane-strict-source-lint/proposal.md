# Extend Control Plane strict source lint

**Architect:** codex

**Architect Role:** assigned

## Why

The current lint gate exempts twenty source files. A full scan found
1,003 findings, including 97 across 19 files outside the Worker entrypoint.

## What Changes

Resolve a verified batch of existing source diagnostics and remove only
its exact-path exclusions after the package checks pass.

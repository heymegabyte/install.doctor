# Check the Better Auth database boundary

**Architect:** codex

**Architect Role:** assigned

## Why

The Worker cannot enforce strict lint on its Better Auth options factory
while the upstream cross-runtime database option resolves as an error type.

## What Changes

Type the two database implementations that actually call the factory and
restore strict lint coverage for that module.

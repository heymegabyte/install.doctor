# Verify Control Plane authority source lint

**Architect:** codex

**Architect Role:** assigned

## Why

Broker and release authority modules remain excluded from strict typed lint.

## What Changes

Repair a bounded set of authority source diagnostics and retire an
exception only after its module and the package verification pass.

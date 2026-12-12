# Strictly check stateless blueprint routes

**Architect:** codex

**Architect Role:** assigned

## Why

Blueprint validation, Markdown conversion, and comparison are hidden
from strict lint by the Worker entrypoint exception.

## What Changes

Mount the four transforms from a strictly checked module. Preserve the
shared diff implementation used by persisted apply previews.

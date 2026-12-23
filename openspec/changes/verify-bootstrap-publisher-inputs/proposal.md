# Assemble usable bootstrap publisher tools

**Architect:** Codex

**Architect Role:** assigned

## Why

All 62 offline checks at 052f9fff pass. The production, activation and renewal jobs omit two modules needed to load the CLI. They also look for legacy signers at a retired location. Either defect blocks an approved installer release even after enrollment.

## What Changes

Use one assembly script for those three jobs. Exercise it with offline fixtures for product isolation, incomplete inputs and signer selection. Load the copied CLI before uploading tools.

## Impact

One owner, Codex. Limit work to the three bootstrap jobs, local checks, shared staging script and this change. Allow ten minutes for implementation and verification. Preserve manual triggers, branches, keys, product policies and protected job boundaries. No provider mutation or signing.

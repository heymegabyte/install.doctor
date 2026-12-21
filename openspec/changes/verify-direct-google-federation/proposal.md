# Verify a dedicated Google federation binding

**Architect:** codex

**Architect Role:** assigned

## Why

The current operator check can match a project and an enabled service account
while its workload has no usable federation binding. A human OAuth client and
a successful secret sync cannot establish workload identity.

## What Changes

Add an explicit read-only mode to the existing Google scope checker. Require a
separate reviewed trust record before any new lookup. Compare the live pool,
provider and direct service account binding. Never mint tokens, use keys,
change grants, inspect secrets or enable sign-in. Keep legacy output unchanged.

## Impact

One owner for the checker and its private fixture tests at 23a17282.
The operator chooses the job and reviews its identity outside this command.

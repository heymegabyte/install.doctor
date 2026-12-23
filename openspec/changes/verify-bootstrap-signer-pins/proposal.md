# Verify both bootstrap signers before a release

**Architect:** Codex

**Architect Role:** assigned

## Why

The offline workflow suite reports 60 passes although both bootstrap jobs pin earlier versions of their signing script. Each job would stop before signing. This is a reproducible release blocker for Install Doctor 208. It does not establish the reason for an unavailable live channel.

## What Changes

Compare each workflow pin to the actual reviewed script during the existing offline checks. Refresh only the two explicit hashes. Preserve all protected steps, signing identities, release branches, manual triggers and repository settings.

## Impact

One owner at 876f4984, ten minutes for this change, two workflow declarations and the existing shell test. No deployment, publication or key access.

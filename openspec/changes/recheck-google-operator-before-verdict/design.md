**Architect:** Codex
**Architect Role:** assigned

## Context

A pinned Node launcher allows 52 seconds for a standalone script. Explicit account selection on resource reads does not prevent configured impersonation or endpoint changes.

## Goals / Non-Goals

Observe configuration before project lookup, between lookups and after IAM. No authentication, permissions, service activation or continuous identity guarantee.

## Decisions

Use the same unforced config read at every boundary. A failed observation invalidates all positive claims, including when IAM itself failed. Preserve the existing redacted rejection vocabulary. Allow five seconds per local observation and fifteen per resource read, totaling 45 seconds of child time. Terminate timed-out children directly. Reuse duplicate-key checks for all observations.

## Risks / Trade-offs

- A profile switched and restored between observations can escape detection. Keep the dedicated profile isolated during use.
- Slow local configuration reads can fail closed. Retry only from a known stable context.
- Roll back the checker and any downstream digest together after review. Requalify before using prior receipts.

## Verification

Run `node --test --test-concurrency=1 openspec/changes/recheck-google-operator-before-verdict/verify.test.mjs openspec/changes/qualify-google-credential-scope/verify-preflight.mjs` with Node 24. The first suite controls subprocess replies for both direct execution and stdin loading. The second uses a synthetic executable and verifies arguments, output redaction, exact IDs and ambiguous JSON rejection. Neither requires a Google profile.

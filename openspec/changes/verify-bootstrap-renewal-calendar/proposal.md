# Use the installed date implementation for renewal days

**Architect:** Codex

**Architect Role:** assigned

## Why

The offline publisher accepted a renewal with the native Mac date command. With GNU coreutils first on the same Mac it treated a Unix timestamp as a filename. That stopped the isolated signer even though the same UTC day was required.

## What Changes

Select date syntax by capability. Check the fixed epoch and converted day before composing the canonical identifier. Keep the existing UTC window, signature and payload checks. Verify only this script changes before updating its static workflow digest.

## Impact

Codex owns the renewal script, its manual workflow digest, the independent date expectation in the offline publisher test and these fixtures at 704fb66a. Budget five minutes. No live credentials, workflow dispatch, signing requests or activation.

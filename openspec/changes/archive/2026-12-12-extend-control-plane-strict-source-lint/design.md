# Design

**Architect:** codex

**Architect Role:** assigned

Use the existing strict profile and current production TypeScript
declarations. Preserve credential, authorization, and release read
contracts. Verify each cleaned module individually and use the standard
package gate to prove integration. Preserve exact exceptions for modules
that still have findings.

The covered modules are:

- `packages/control-plane/src/bootstrap.ts`
- `packages/control-plane/src/broker-approval-managed-signer.ts`
- `packages/control-plane/src/broker-exact-plan-d1-authority.ts`
- `packages/control-plane/src/broker-run-intent-authority.ts`
- `packages/control-plane/src/broker-run-intent-d1-store.ts`
- `packages/control-plane/src/desktop-release-channel.ts`
- `packages/control-plane/src/env.ts`
- `packages/control-plane/src/http-security.ts`
- `packages/control-plane/src/release-channel.ts`
- `packages/control-plane/src/release-keyring.ts`
- `packages/control-plane/src/release-store.ts`

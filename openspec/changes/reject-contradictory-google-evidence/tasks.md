- [x] 1.1 Reproduce the false match and pin scope and trust stop conditions.
- [x] 1.2 Reject contradictory and incomplete projected responses while preserving valid metadata.
- [x] 1.3 Verify offline regression, standalone and stdin behavior, strict OpenSpec and handoff pins.

## Local qualification

Use a sterile temporary home and deny outbound traffic. Run the following from the repository root with Node 24.

```sh
node --test --test-concurrency=1 --experimental-test-coverage \
  --test-coverage-include='**/check-google-credential-scope.mjs' \
  openspec/changes/recheck-google-operator-before-verdict/verify.test.mjs \
  openspec/changes/verify-direct-google-federation/verify.test.mjs
node openspec/changes/qualify-google-credential-scope/verify-preflight.mjs
```

The initial 29 failure controls exposed false acceptance. A separate label test caught an overbroad draft. The final checker passed 45 operator and 91 federation tests and the original preflight. The isolated combined rehearsal substituted this checker and trust suite over Install Doctor 31b0b236 with Post Vision 80d66c01 and the historical Swarmlink fixture. Its 49 activation and 91 federation checks passed. This was a local candidate comparison. No published pin or production evidence changed.

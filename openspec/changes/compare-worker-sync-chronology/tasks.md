- [x] Characterize the historical receipt and reproduce the missing chronology.
- [x] Compare normalized scoped evidence without provider access.
- [x] Verify positive and negative controls, the original check and OpenSpec.

## Offline verification

Run with Node 24.24.0 from the repository root.

```sh
node --test --experimental-test-coverage --test-coverage-include=scripts/compare-worker-sync.mts openspec/changes/compare-worker-sync-chronology/compare.test.mts
openspec validate compare-worker-sync-chronology --strict
```

The initial refusal-only implementation failed the quiescent source and inclusive observation deadline cases. Additional tests exposed acceptance of tied observation cutoffs and proxy records before correction. All 15 comparator tests passed. Node reported 100% lines, branches and functions on the comparator. Strict TypeScript and a network-denied run of 196 tests including the five nearby provider suites passed.

Assertions caught 34 of 35 targeted faults. Removing the explicit data-property check survived because accessor descriptors still lack a usable value. Retain the check for clarity. Full mutation coverage remains unmeasured. No provider account or actual source history was used.

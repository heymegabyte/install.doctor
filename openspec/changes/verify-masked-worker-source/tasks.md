## 1. Verify the source independently

- [x] Exercise a newer source edit with a successful historical sync.
- [x] Reject mismatched, malformed and incomplete observations without disclosing response data.
- [x] Verify the exact query, legacy behavior and strict OpenSpec validation.

## Evidence and limits

Four initial tests failed without the new function. Five source tests now pass. The network-denied suite passed all 201 tests, including the original Worker, Google and destination checks. Node 24 reported 100% line, branch and function coverage in both affected modules. Stryker killed 476 of 502 Worker verifier mutants and 213 of 228 chronology mutants. These figures cover the two modules only.

A separate approved operator check returned the exact expected count and latest visible edit time. The source and prior job dates alone cannot establish a complete interval or exclude later deletion. Keep runtime verification and activation separate.

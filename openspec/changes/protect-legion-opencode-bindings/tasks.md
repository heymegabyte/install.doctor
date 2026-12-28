## 1. Scope

- [x] 1.1 Verify the installed adapter, status, broker and identity fields while keeping values private.
- [x] 1.2 Prove denial paths, argument handling, child exit propagation and absence of credential output.
- [ ] 1.3 Validate the host preflight, independent review and pinned publication.

## 2. Rollout

- [ ] 2.1 Migrate an idle test subject using an expected configuration revision and verify no inline credential remains.
- [ ] 2.2 Confirm a native run and readback before expanding. Preserve holds, waits and ownership.

- [x] 2.3 MEG-1781 rejects extra preflight arguments before accessing the host or resolving credentials.

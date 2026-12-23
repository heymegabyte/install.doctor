# Report only a confirmed local timeout

**Architect:** Codex
**Architect Role:** assigned

Codex owns the checker and its operator tests at 657af27b. Timebox 15 minutes. Use the child result from [Node 24 spawnSync](https://nodejs.org/docs/latest-v24.x/api/child_process.html#child_processspawnsynccommand-args-options). A local process on 24.24.0 returned ETIMEDOUT, null status and SIGKILL when the configured timeout elapsed. Require all three together. Never infer this from stderr, status alone or elapsed time.

The optional --report-timeout mode is confined to basic scope checks. Return timeoutAt only with the matching unverified result. Preserve the configuration check after each lookup. A conflicting operator recheck supersedes the resource result. Never expose arguments, profile contents or error objects. Validate both script and stdin entry points with synthetic inputs. Before promotion replay the original operator and federation controls, the full published OAuth fixture and a real local child timeout under a denied network profile.

Rollback by restoring the previous pinned consumer. Receipts cannot retroactively identify why an earlier read failed.

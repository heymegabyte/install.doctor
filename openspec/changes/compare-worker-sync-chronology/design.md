# Operator metadata contract

**Architect:** Codex

**Architect Role:** assigned

Use Node 24 to import `compareWorkerSync(reviewed, evidence, nowMs)` from [the comparator](../../../scripts/compare-worker-sync.mts). Supply trusted normalized plain records in memory, never raw provider payloads, values or log messages. Reject duplicate fields and incomplete pagination before projecting records. The operator confirms the US profile, Production root, connection, Cloudflare account and exact Worker independently. This helper cannot authenticate its inputs.

- `reviewed` has six distinct lowercase UUIDs named `organizationId`, `projectId`, `environmentId`, `folderId`, `connectionId` and `syncId`, plus `worker` (script ID). Each `scope` below must be independently resolved to those same fields. Never fill missing evidence from the plan.
- `evidence` has exactly `observedAt`, `source`, `sync` and `audit`. Use canonical UTC ISO strings with milliseconds after the Unix epoch. The observation must strictly follow both events. Pass the trusted evaluation time in epoch milliseconds. This local check allows one minute from observation, with no future skew, to bound replay of an old assessment. Job age alone is unrestricted.
- `source` has `scope`, `latestChangeAt` and `completeThrough`. Include relevant source edits, deletions and configuration changes in the approved scope. Never substitute the sync record's update time. Both coverage markers must equal the observation cutoff and require complete evidence through that instant.
- `sync` has `scope`, `state` and `lastSyncedAt` from the [pinned historical check](../../../scripts/check-infisical-worker-sync.mjs), plus `syncStatus`, `lastSyncResult` and `lastSyncJobId` from the same scoped metadata observation. State must be `verified` and both status fields `succeeded`.
- `audit` has `scope`, `completeThrough`, `event` (`secret-sync-sync-secrets`), `destination` (`cloudflare-workers`), `jobId`, `jobRanAt` and `status` (`succeeded`). Use exact, opaque job IDs of 1–256 visible ASCII characters. Select the unique latest attempt, including retries. Require an exact match to the job ID and success time. Reject later attempts, ties or incomplete history before projection.

These are normalized fields. The [queue](https://github.com/Infisical/infisical/blob/d41e1f55abd8de257876e2b7f0e333f001d03e94/backend/src/services/secret-sync/secret-sync-queue.ts#L712-L785) and [audit event](https://github.com/Infisical/infisical/blob/d41e1f55abd8de257876e2b7f0e333f001d03e94/backend/src/domains/platform/audit-log/ce/models/event-type.ts#L432) are separate evidence. The pinned receipt alone lacks identity and coverage. Where the plan does not expose audit history, omit the audit or provide null and expect unverified. Never infer dates, scope or completeness from a successful response. No automatic collection is installed.

`source_newer` means the latest relevant change followed the recorded success. `success_after_change` describes completion order only. A concurrent edit can precede completion without inclusion. Verify the revision consumed, possible pending-version fallback, traffic and encrypted bindings separately. Equal timestamps or invalid evidence yield `unverified`. No result proves freshness of the served values, sign-in or release authority.

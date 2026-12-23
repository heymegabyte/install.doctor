# Google metadata error attribution

**Architect:** Codex

**Architect Role:** assigned

## Evidence and decision

The installed Cloud SDK defines a generic TokenRefreshError in googlecloudsdk/core/credentials/exceptions.py. It wraps a supplied cause. The separate google_auth_credentials.py and google/oauth2/reauth.py paths emit explicit required or needed language. In a synthetic project read on 3b6dea12 a temporary server failure and an explicit challenge generated identical advice.

Classify only bounded, completed nonzero CLI replies. Treat a generic refresh wrapper and suggested login command as insufficient evidence of an interactive requirement. Recognize explicit challenges and a limited set of transport or service errors. Refuse to attribute mixed evidence. Preserve only fixed outcomes in stdout. Process interruptions, unknown formats and contradictions remain unverified. No diagnosis should trigger a login or retry.

Use the same path for configuration, project, service account and direct binding reads. Leave metadata matching, operation count, deadlines, account selection and the workloadAccess hold intact. Keep the source executable as a standalone pinned blob.

## Verification and rollback

Run the operator and federation fixtures with Node 24, stdin and file modes and network disabled. Replay with the corrected Git blob and no production profile. Require exit 1 and unchanged stop positions for classified failures. Keep the deployed launcher and historical replay on their prior pin until independently reviewed. Compare new revision and SHA-256 before promotion. Revert the checker and matching test updates together on regression, restore the last verified launcher and retain the hold. No offline fixture proves the cause of an earlier live failure.

## Operator decisions

- reauthentication_required means explicit challenge language or invalid_grant with the required reauthentication subtype. The operator owns any interactive recovery.
- transient_failure means recognized network or server evidence. Keep the hold and investigate availability before a separately authorized read.
- unverified means missing, conflicting or unknown evidence. Do not infer a login requirement from this status.

The operator and direct federation suites passed 173 tests with Node 24.24.0. The existing verify-preflight.mjs also passed. These synthetic checks use no accounts. Before repinning consumers, require the complete offline replay against the proposed revision. Review the launcher hash and preserve the existing check count in each integration group.

## Noninteractive SDK 569.0.0 follow-up

Codex owns this correction on 6895c4f1. In googlecloudsdk/core/credentials/google_auth_credentials.py, the refresh handler catches ReauthRequiredError when it cannot prompt. It raises ReauthFailError with the exact reason. The prefix comes from third_party/google/auth/exceptions.py. The wrapper and guidance come from googlecloudsdk/core/credentials/exceptions.py. This path omits the original error subtype.

Accept the complete quiet challenge as a standalone message or anchored after the known refresh wrapper. Support the CLI error prefix and standard guidance. A partial phrase, unrelated prefix, extra cause, explicit denial or service failure cannot establish the challenge. Retain the nonzero exit, profile recheck, absence of retries and fixed output. Only use synthetic fixtures. No conclusion about a live account follows.

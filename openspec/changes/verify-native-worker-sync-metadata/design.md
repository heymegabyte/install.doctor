**Architect:** Codex

**Architect Role:** assigned

Codex owns scripts/check-infisical-worker-sync.mjs and this change at cdfb1638. Budget 18 minutes. This is operator provisioning evidence, independent of application UI, the workload canary and the Google credential check. Publish only on main. Consume the verified Git object in the operator skill. Leave master and host scheduling untouched.

The [Infisical API reference](https://infisical.com/docs/api-reference/overview/introduction) points to the [US instance OpenAPI document](https://app.infisical.com/api/docs/json). Its 21 December 2026 SHA-256 was 2ff0172502f1c4d56a315a322834d62ecd46334a91305fd9471550fc65a86cc4. Read only the project and the specific Cloudflare Workers sync, in order. Use the US HTTPS endpoint, prevent redirects, reject ambiguous JSON, validate the production environment in both replies and check both embedded and direct identities. The live shape includes a second includeAllSubFolders option. Reject contradictions.

Give the module the identifier-only plan as text and a short-lived operator session in memory through the authorized caller. Accept exactly organizationId, projectId, projectName, environmentId, folderId, connectionId, connectionName, syncId, syncName and worker. Keep IDs outside this repository. Require the caller to check the selected account, tenant and domain first. Never return raw bodies, provider messages, credentials or request headers.

A successful receipt describes historical provider status. It cannot prove value equality, that a new sync would succeed, the current Worker release, account independence or a completed login. Use direct Worker metadata and an authorized journey separately. On mismatch retain the current hold and require operator review. Retire by removing the caller pin. No remote rollback is needed.

## Checks and limits

The provider exposes both syncStatus and lastSyncResult. Require both to be succeeded and a nonempty job reference. Reject malformed environment entries. An independent review reproduced both failure modes with synthetic replies before repair. Preserve provider timestamps to the millisecond, and do not infer delivery from a Worker version created near that time.

All 33 focused checks and four neighboring suites passed with the network denied. C8 reported 100% lines, statements, functions and branches in the new module. Mutation detection improved from 282 of 323 to 348 of 364. These results cover the module alone. The operator Mac required its existing system certificate trust for a verified live read. Authentication, workload identity, private value equality and ongoing maintenance are separate.

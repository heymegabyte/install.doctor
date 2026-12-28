## Design

Paperclip 2026.1207.0 builds PAPERCLIP_RUN_ID, PAPERCLIP_COMPANY_ID and PAPERCLIP_AGENT_ID for local OpenCode runs. Bind the launcher to this host, a UUID pair and the approved profile digest. Keep its location independent of the project checkout. Reject wrong or missing identity, writable or linked paths, stale policy, unknown arguments to preflight and a missing broker before starting work.

Use the host's absolute get-secret resolver for LITELLM_API_KEY only. Ignore inherited API keys. The [OpenCode configuration](https://opencode.ai/docs/config/) uses an environment placeholder. The controller's secret stays off the board, images and sandbox environments. This is for trusted workers on one host account. A local process running as the controller is in the controller trust domain. IDs prevent accidental misrouting and are not credentials.

A board configuration read masks values. Never use that response to import a new company secret. Use guarded adapter replacement with a configuration revision. Keep the existing model, local Paperclip API, managed bundle and permission flags. Refuse active or paused agents and require live readback. Reversing a pilot means holding the worker and restoring the prior command with a protected reference. Never write the former value back into a revision.

## Evidence

MEG-1544 repeatedly failed local setup through the obsolete SSH target. The current trusted Legion resolver matched the existing binding in memory. Slots with separate holds require their owner. No new funding or admission is created.

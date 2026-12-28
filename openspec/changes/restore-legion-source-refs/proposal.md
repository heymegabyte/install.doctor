## Why

On 28 December, 40 of 44 Git workspaces for active projects could not resolve the base branch. MEG-1544 failed before OpenCode launched because the detached checkout lacked master. Supplying verified refs fixed the setup failure. A missing source reference must not be reconstructed from an arbitrary detached HEAD.

## What Changes

Install a guarded importer for missing local branches only. Use an independently verified GitHub tip plus an optional private Git bundle. Preserve existing history, worktree state, tracking refs, holds and issue ownership. No push or branch switching.

## Capabilities

### New Capabilities

- `legion-source-intake` applies to the trusted Legion control plane.

## Impact

Reversible operator action only. Paperclip owns assignments and lifecycle. No provider purchases, new processes on a schedule or permission changes.

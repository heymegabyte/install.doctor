# Desktop Wayland Portal, libei/EIS Input, and Clipboard Runtime Lifecycle

This specification defines the reusable Ubuntu and Linux desktop automation runtime invariants for managed Cua, Wayland, KasmVNC, and remote browser/desktop runners provisioned through Desktop Tools (`install.doctor`). These invariants ensure deterministic multi-monitor capture, physical-user preemption safety, and zero clipboard leakage across leased automation sessions.

## 1. Rotating Wayland XDG Desktop Portal Capture Grants

Wayland screen capture sessions rely on `org.freedesktop.portal.ScreenCast` and PipeWire stream tokens rather than ambient X11 root-window reads. Long-lived or multi-session runners must validate capture grants before every frame or observation tick:

- **Grant State Invariants**: Every active capture grant must record and verify:
  - `portalTokenId` and explicit expiration timestamp (`expiresAtMs`).
  - `compositorSessionId` bound to the active Wayland compositor instance.
  - Monotonic `rotationGeneration` counter incremented on every token refresh or re-authorization.
  - `monitorGeometryFingerprint` computed from the active display topology (connector IDs, logical layout coordinates, scale factor, and pixel dimensions).
- **Mandatory Re-Grant Conditions**:
  - When `nowMs >= expiresAtMs`, or when the active `compositorSessionId` diverges from the grant's bound compositor session.
  - Immediately upon any display topology or resolution change (`currentGeometryFingerprint !== grant.monitorGeometryFingerprint`), such as hot-plugging virtual monitors, KasmVNC viewport resizing, or DPI scale changes.
- **Fail-Closed Capture**: If a portal token is expired or geometry-mismatched, frame capture must block and trigger a fresh XDG portal grant request rather than emitting stale, cropped, or misaligned PipeWire buffers.

## 2. libei / EIS (Emulated Input Server) Preemption and Device Lifecycle

On Wayland desktops using `libei` / EIS (Emulated Input Server) or portal-mediated input injection, automated pointer and keyboard streams share the compositor seat with physical or interactive operator sessions:

- **Immediate Preemption on Physical Activity or Revocation**:
  - The input runtime must monitor physical user mouse/keyboard events and lease ownership state.
  - Upon detecting physical user input activity (`physicalActivityDetected`) or control-plane lease revocation (`leaseRevoked`), the runtime must immediately transition the EIS device state to `paused` and drop queued synthetic input actions.
- **Fresh Handshake and Monotonic Epoch on Resume**:
  - A paused or revoked EIS device cannot resume injecting input by simply re-enabling the prior stream.
  - Resumption requires a fresh EIS device handshake (`deviceHandshakeId`) and a strictly increasing monotonic `deviceEpoch` (`nextEpoch > pausedEpoch`), explicitly authorized by an active lease epoch.
- **Coordinate Bounding**: Pointer actions must be validated against the current `monitorGeometryFingerprint` verified by the active portal capture grant.

## 3. Clipboard Ownership Preservation

Automated desktop and browser sessions frequently stage text or structured payloads through the host clipboard (`wl-clipboard` / XDG portal clipboard). To prevent clobbering an operator's personal clipboard or leaking session secrets after lease termination:

- **Pre-Session Snapshot**: Before writing any automation payload to the host clipboard, snapshot the prior physical-user clipboard metadata (`priorUserDigest`, `priorUserUpdatedAtMs`, and restoration availability) without logging raw sensitive clipboard contents.
- **External Edit Preservation**: Track the digest and timestamp of the last automation clipboard write (`sessionWrittenDigest`). If the live clipboard digest diverges from `sessionWrittenDigest` while the session is active, an external physical user edit occurred; mark the clipboard as user-owned and never overwrite or clear that newer user content during cleanup.
- **Deterministic Lease-Release Cleanup**:
  - When the session lease releases or terminates, inspect current clipboard ownership:
    - If a newer external physical user edit is present, **preserve** the newer user clipboard untouched (`preserved-external-user-clipboard`).
    - Otherwise, if a prior physical user clipboard snapshot exists before session injection, **restore** the prior user clipboard (`restored-prior-user-clipboard`).
    - Otherwise, if the clipboard still holds session-injected data and no prior user clipboard existed, **clear** the session clipboard (`cleared-session-clipboard`).

## 4. Verification and Evidence Posture

Consistent with Desktop Tools evidence rules (`docs/desktop-tools/implementation-runbook.md`):

- **Repository / Fixture Verification**: Pure state-machine tests and local runtime contract suites prove deterministic grant rotation, EIS epoch enforcement, and clipboard state transitions (`fixture-verified`).
- **Live Host Verification**: Live Wayland compositor (`gnome-shell` / `kwin_wayland` / `sway`), PipeWire portal prompt binding, and `libei` socket verification require an authorized Linux desktop runner target (`verified-live`). Never promote fixture validation to a live host claim without target-bound receipts.

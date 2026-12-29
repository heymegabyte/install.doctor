# GPU Ollama fleet

## ADDED Requirements

### Requirement: Capability-gated GPU enrollment
Install Doctor SHALL enroll Linux NVIDIA Ollama nodes only when the first GPU has at least 8 GiB VRAM, unless an operator explicitly overrides the guard.

#### Scenario: Zen low-VRAM GPU
- **WHEN** a host reports a 2 GiB NVIDIA GPU
- **THEN** Ollama installation and LiteLLM enrollment are skipped

### Requirement: Desktop-safe inference
Ollama SHALL remain independent of the live GNOME/KasmVNC chain and SHALL not replace or stop its display services.

#### Scenario: Inference while remotely connected
- **WHEN** Ollama serves a request on Legion or Omen
- **THEN** the live KasmVNC desktop remains reachable and returns a non-blank framebuffer

### Requirement: Authenticated rotation
LiteLLM SHALL rotate common model aliases across eligible Ollama nodes using authenticated origins, health-aware retries, and no duplicate deployment entries.

#### Scenario: Omen enrollment
- **WHEN** Omen exposes the approved model through its authenticated Cloudflare origin
- **THEN** each governed local alias contains one Legion deployment and one Omen deployment

### Requirement: Preserve active macOS inference during provisioning
The macOS recipe SHALL preserve a loaded managed Ollama job when its installed configuration matches the candidate and defer a differing configuration until maintenance. The recipe SHALL defer activation when an unmanaged Ollama job or loopback Ollama API is already present.

#### Scenario: Equivalent launch agent
- **WHEN** provisioning renders a semantically equivalent plist for the loaded job
- **THEN** the running PID and installed plist remain unchanged and the approved model is checked

#### Scenario: Configuration drift during service
- **WHEN** the rendered plist differs while the managed job is loaded
- **THEN** provisioning returns the maintenance-required result and preserves the installed plist and PID

### Requirement: Preserve active Linux inference during provisioning
The Linux recipe SHALL serialize its systemd changes. It SHALL preserve
an active service when its managed drop-ins already match, and defer
managed drift or a pending daemon reload until maintenance.

#### Scenario: Running Linux service already configured
- **WHEN** the active unit has no pending daemon reload and its managed drop-ins match
- **THEN** provisioning checks the approved model and preserves the running PID and drop-ins

#### Scenario: Linux drift during service
- **WHEN** managed drop-ins need changes or systemd reports a pending daemon reload
- **THEN** the recipe returns a maintenance-required result without changing drop-ins or restarting the active unit

#### Scenario: Linux service stopped for maintenance
- **WHEN** the unit is stopped and the operator reapplies provisioning
- **THEN** the recipe installs the needed drop-ins, reloads systemd, and enables and starts the service

### Requirement: Gate Linux provisioning on observed memory pressure

Use Linux full memory pressure over the kernel's ten-second reporting
window when available. Provisioning SHALL defer at 1.00 percent or above
and retain the existing swap-usage fallback when the signal is unavailable.

#### Scenario: Idle swap remains allocated

- **WHEN** Linux has allocated swap and a valid full pressure measurement below 1.00 percent
- **THEN** swap allocation alone does not stop provisioning and the other eligibility checks still apply

### Requirement: Terminate upstream credentials at the Ollama origin proxy

The managed proxy SHALL forward only its fixed upstream host header,
the caller's response negotiation, and headers for the validated JSON body.

#### Scenario: Authenticated request includes edge or session headers

- **WHEN** a valid Ollama request includes Cloudflare Access credentials, a cookie, or forwarding headers
- **THEN** the native Ollama upstream receives only the permitted headers and the validated request body

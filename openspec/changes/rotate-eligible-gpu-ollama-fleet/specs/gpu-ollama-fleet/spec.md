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

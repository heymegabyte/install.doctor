# Tasks

## 1. Eligibility and reconciliation

- [x] 1.1 Add a failing-first 8 GiB VRAM eligibility contract and implement the default exclusion.
- [x] 1.2 Add an idempotent LiteLLM Ollama-node reconciler.
- [ ] 1.3 Install and verify Omen Ollama, authenticated ingress, shared model, and LiteLLM rotation.
- [ ] 1.4 Repair Zen's Coolify connection while confirming Ollama remains absent.

## 2. Integrated verification

- [ ] 2.1 Verify Legion and Omen GPU inference through LiteLLM and confirm all three KasmVNC desktops remain healthy.

- [x] Install and verify Omen's origin request and drain admission
  using the reusable Install Doctor proxy. The implementation was
  extracted from Legion's verified origin proxy with a user-owned
  default drain marker. The streaming fixture verifies slot lifetime,
  cancellation, the model allowlist, and bounded requests.

The disposable Omen canary passed authenticated readiness, drain and
recovery, and missing-token rejection against native Ollama. The
installed Omen proxy was replaced atomically while idle with SHA-256
`5ae6c307193686b60871612826b7c6a1b712f8cb45be4be71d1a1eb7b3d8695a`.
The existing user service and loopback port remained the entry point.
With its actual credential, readiness and new embedding requests
returned 503 during a bounded drain test. After marker removal the real
origin returned 768 embedding dimensions. Missing credentials received
401. The old script is saved as
`~/.local/bin/ollama-auth-proxy.ts.pre-admission-20261128`.
Coolify ingress and distributed admission remain open.

The managed Mac now uses the shared proxy with the two installed
and approved models. The operator-set `OLLAMA_PROXY_MODELS` may
narrow the supported policy only. This same subset controls readiness
and request acceptance. The fixture checks readiness with the
two-model inventory, rejects a supported but excluded model, and
exercises failure on an incomplete inventory.

The installed Mac proxy SHA-256 is
`cb7860182e2117d692ed9331ca09697ec8a39cbf028ed6b02c34e664d248256d`.
A first launchd reload encountered transient bootstrap error 5.
The original plist was restored and its service restarted. A
bounded retry after domain release activated the validated new
plist. Actual loopback checks passed readiness, HTTP 401 without a
token, HTTP 403 for the excluded model, and an authenticated
768-dimension embedding. The existing tunnel and native Ollama
service were unchanged. The previous plist is retained with suffix
`.pre-shared-admission-20261128` for launchd rollback.

After the Mac LaunchAgent reload, the existing Cloudflare Tunnel
returned HTTP 401 for both missing and invalid origin credentials.
With the enrolled credential, readiness reported available, returned
503 while the scoped drain marker existed, and recovered when it was
removed. A fresh embedding through the authenticated Tunnel returned
768 dimensions at 2,048 context tokens. These are checks from the
managed Mac's enrolled network. Coolify's gateway transport and
distributed exclusion still require their own tests.

The shared proxy now reads credentials from a bounded, owner-only
regular file and refuses symlinks. The streaming regression fixture
also verified rejection of group/world-readable, symlinked, oversized
and absent credentials, plus immediate recognition of an atomically
rotated private token. The existing managed Mac credential conformed
to the policy. Its installed proxy was updated while idle, launched
through its current LaunchAgent, and passed authenticated readiness.
Installed SHA-256:
`3921750c3cd10656015b142d7878b8c39653affe9f60459b4727275a1de13a97`.
The previous script remains with suffix
`.pre-token-permissions-20261128`. This revision has not yet been
adopted on Omen or Legion.

The November 28 macOS arm64 canary advanced the existing launchd
proxy from SHA-256 `3921750c…` to the Install Doctor stream fix
`93f10788`, SHA-256
`eaf722c94023aea7d0d84a17068f18d72b84438738316f405d7de86778177822`.
Authenticated readbacks showed an empty admission queue while drained
before and after restart. The marker was removed before reopening.
The local proxy rejected a missing credential, and the Mac Tunnel
endpoint rejected missing and invalid credentials. Both returned
768 embedding dimensions to an authenticated caller. Ollama 0.40.13
reported the pinned embedding model on 100% GPU at 2,048 context.
The existing two-model allowlist remained in use. For rollback, use
`~/.local/state/install-doctor/ollama-admission-proxy.pre-stream`
under a verified drain and restart the same launchd job. Hosted
LiteLLM transport and distributed admission are still open.

The Legion, Omen, and managed Mac inventories matched the approved
digests for their configured model subsets. Install Doctor now uses
those digests for both readiness and inference admission. The
regression fixture changed an approved model's digest while retaining
its name. Readiness and inference returned 503 and the upstream
received zero inference requests. The Mac canary then deployed
SHA-256 `a26b14028cad2a847a19e89377996783db39e670ce2dcd1092357c71b8ee5442`
under drain and passed a 768-dimensional authenticated embedding.
Rollback copy: `~/.local/state/install-doctor/ollama-admission-proxy.pre-digest`.
Omen's updated generation and hosted gateway rollout remain pending.

The managed Mac completed an OpenAI-compatible tool cycle over its
authenticated Tunnel route on November 28. The verifier required
exactly one allowed tool, checked its arguments against the synthetic
lookup key, correlated the result by tool-call ID, and verified the
final answer. The first call took 34,820 ms and the follow-up 2,130 ms.
Ollama reported all 6,725,776,178 loaded bytes on GPU for the approved
`qwen2.5:7b-instruct` digest.

This request used the OpenAI-compatible endpoint and loaded a
32,768-token context. The native embedding test used 2,048. The Mac
launchd Ollama job has no explicit `OLLAMA_CONTEXT_LENGTH`. This
exposes a context-policy gap for OpenAI-compatible requests and a
potential cold-load latency issue. Verify an explicit native default
and enforce route-specific context limits before treating the Mac's
OpenAI-compatible path as production-ready. No model or launchd
configuration changed during this canary.

The managed Mac recipe now sets `OLLAMA_CONTEXT_LENGTH=2048` in its
local-only launchd job. The live update drained the proxy, waited
for its native HTTP connection to close, and unloaded the exact
synthetic model from the earlier canary before restarting Ollama.
An authenticated OpenAI-compatible request through the Tunnel
returned the expected reply in 6,429 ms from an empty model
inventory. Native Ollama reported 2,048 context and all
4,643,283,270 bytes resident on the GPU. This verifies the default
for the OpenAI-compatible path. The separate native request limit
and hosted gateway acceptance are outside this test. Roll back with
`~/.local/state/install-doctor/ollama.pre-context.plist` under drain.

Two authenticated Tunnel requests verified the managed Mac's context
behavior with caller overrides. The OpenAI-compatible chat request
provided 65,536 at both the top level and inside `options`; native
Ollama reported 2,048 context. The native generate request supplied
`options.num_ctx=65536`; the proxy clamped it and native Ollama
reported 4,096 context. Both responses completed with the approved
model fully on the GPU. This covers the tested override shapes on the
Mac origin. The hosted LiteLLM path remains unverified.

A November 28 authenticated OpenAI-compatible stream through the Mac
Tunnel returned HTTP 200 and `text/event-stream`. The first bytes
arrived after 8,220 ms. The local admission check showed one active
request while the client was reading. After the client canceled the
HTTP request, zero active slots and available admission were observed
within 347 ms. This proves cancellation propagation to the Mac
proxy's admission counter. It does not measure when native GPU
execution stopped or establish hosted multiworker coordination.

The reusable proxy now uses an overall upstream deadline instead of
a socket idle timeout. The configured budget starts when the proxy
opens the native request. Fixtures used a two-second budget: a stream
that emitted data every 50 ms was terminated at the deadline, and a
request with no upstream response headers received HTTP 504. The
production default is five minutes. This does not change the separate
client upload deadline.

The managed Mac adopted SHA-256
`342e77f3bffef64a88099a8344ed9b695139cd8b44302b0cbf91994d448d8cad`
under a zero-in-flight drain and returned a 768-dimensional embedding
over the authenticated Tunnel after reopening. The deadline cases
were exercised against an isolated native fixture. The retained
rollback is `~/.local/state/install-doctor/ollama-admission-proxy.pre-deadline`.
Other hosts and hosted LiteLLM remain separate rollout targets.

The Linux recipe supplies a 4,096-token native default in a separate
systemd drop-in when it is absent. It preserves an existing regular
context drop-in. This matches Legion's deployed setting. On Omen,
the same drop-in was installed under a zero-in-flight drain, and
systemd read back the effective setting after the native restart.
An authenticated OpenAI-compatible Tunnel request then completed
with a 4,096-token context and all 4,920,128,306 bytes of the pinned
model reported in GPU memory. To revert the Omen change, drain first,
remove the newly owned drop-in, reload systemd, and restart Ollama.

- [x] Reconcile the macOS native launch agent without restarting an active job.
  On 2026-11-28 UTC, ran the normal recipe on the managed Mac. The equivalent
  plist passed with approved model digest prefix `845dbda0ea48` and native
  PID 71654. A candidate using an isolated cache path containing an ampersand
  returned exit 20 and preserved both PID and installed plist SHA-256.
  A macOS fixture verified fresh activation with a valid plist and refusal to
  activate while a Homebrew job is present.

- [x] Reconcile Linux Ollama without interrupting active inference.
  At 2026-11-28 21:06 UTC the normal Legion recipe returned zero,
  found the approved model, and preserved active PID 1871850 and
  all six drop-in SHA-256 hashes. A disposable Linux fixture ran the
  privileged reconciliation block against isolated paths and verified
  active drift refusal, inactive activation order, equivalent reapply,
  and refusal when systemd reports a pending daemon reload. Omen's
  normal recipe took its existing swap-pressure skip at 4 GiB.
  For a changed Linux configuration, drain admission and stop the unit
  in maintenance before reapplying the hook.

- [x] Use kernel PSI full avg10 for Linux memory pressure admission.
  On November 28 Omen showed 4 GiB of allocated swap, 15 GiB of
  available RAM, 0.00 percent full pressure and zero swap I/O in
  two sampled intervals. The normal recipe reached approved model
  verification and preserved its native Ollama PID 1955635.
  Fixtures accepted idle swap, deferred at the 1.00 percent full
  pressure threshold and retained the 4 GiB swap fallback for an
  invalid PSI sample. This threshold gates provisioning. It does
  not establish model sizing or concurrent workload headroom.

- [x] Verify native Apple Silicon inference admission through the
  enrolled Mac Tunnel. On November 28 the initial two 192-token
  requests did not both complete within the 48-second canary
  deadline. The revised, platform-sized canary admitted two 48-token
  requests in 12.799 and 13.797 seconds, refused the excess request
  with HTTP 503, and recovered both slots. Native Ollama reported
  the pinned model at 2,048 context and 100 percent GPU. The macOS
  memory-pressure tool reported 57 percent system-wide free memory
  after the run. The installed shared canary matches the candidate.
  This records the test budget, not a production request limit or
  proof of hosted multiworker capacity.

- [x] Prevent the opt-in host post-install path from replacing the
  hardened origin with its earlier inline proxy. Verify the existing
  managed origin with enrolled authentication and leave registration
  to the authorized controller. November 29 checks passed against
  the live Legion, Omen, and Mac origins. A missing or wrong credential
  failed on Legion without creating or overwriting it. Default-off
  provisioning remained inert in all 16 policy checks. Hosted gateway
  verification remains open while its liveliness route returns 530.

On November 29 Legion, Omen, and the enrolled Mac adopted the pinned
post-install hook from `828e90d7` at the normal
`~/.local/bin/post-installx/post-litellm-enroll.sh` path. The path was
absent on these hosts before adoption. The staged check and two
consecutive installed invocations succeeded against each host's
managed origin. The installed digest remained
`5189a60dac84e07eeb06a63b2cc2425ed488d843e03049b25199f6719c71b9e8`.
No origin restart or gateway registration was required for adoption.

- [x] Serialize YAML catalog reconciliation on the controller and
  reject a changed source revision before activation. Preserve the
  original mode and ownership and suppress parser excerpts. All
  21 catalog fixtures passed on macOS and Legion Linux, including
  rejection of a concurrent writer and a successful retry. Writers
  must share the catalog directory lock or be serialized by the
  controller. The hosted catalog was not changed.

- [x] Require explicit authenticated readiness before editing an active
  catalog. Keep read-only planning and disposable staged editing
  explicit. All 23 fixtures passed, including a saturated origin
  reporting inconsistent readiness. A separate live Legion loopback
  probe enrolled one disposable route, reapplied with zero additions,
  and preserved the synthetic cloud provider reference. The hosted
  controller and live catalog were outside that canary.

- [x] Require the exact model admitted by the destination origin
  before writing an active catalog. All 23 fixtures passed. With a
  ready Legion origin, an authenticated unapproved model received
  HTTP 403 and the disposable catalog stayed byte-identical. The
  approved model added one route and zero on reapply. No hosted
  gateway configuration was changed.

- [x] Reconcile the Linux kernel loopback policy when local-only Ollama
  is explicitly selected. On November 29 the live Linux reconciliation
  passed against Legion's existing active filter. It refused to modify
  Omen's active service with pending policy and left its PID and drop-in
  state intact. On a newly started service the hook verifies ingress and
  egress before enabling it and stops it if verification fails.
  macOS and cloud-allowed policies have no kernel-filter change here.

- [x] Extract Legion's verified Linux/NVIDIA AppArmor role for a second
  managed host. On November 29 the Omen canary, with Ollama 0.40.14,
  driver 595.99.02 and an RTX 3080 Ti, ran the source policy in a
  private namespace. It returned a 768-dimensional embedding with
  all model data in VRAM and the child inherited enforcement. The
  reusable artifact changes only that profile's name and peer label.

- [x] Terminate credentials at the native origin proxy. The streaming
  fixture confirms that synthetic Cloudflare credentials, secondary
  Ollama credentials, cookies, and a client address never reach the
  upstream while response negotiation and streaming still work.

- [x] Deploy origin credential termination on the enrolled Omen and
  Mac canaries. On November 29 both adopted the exact Install Doctor
  artifact from `86d7678f` with SHA-256
  `c8785845e3a7df9a96f580aaf244ee59f46087bb087496f989564628366cfd01`.
  Each origin drained with zero requests and no loaded models, then
  reopened and returned HTTP 401 without credentials, an authenticated
  version read, and a 768-dimensional embedding. Both native models
  unloaded afterward. On Mac the existing two-model scope also denied
  the excluded coding model with HTTP 403.
  Omen's user unit now selects
  `~/.local/bin/ollama-admission-proxy.c8785845.mts`. Drain and restore
  `~/.local/state/install-doctor/ollama-proxy-unit.pre-edge-headers` to
  the `90-install-doctor-stream.conf` drop-in, then reload and restart
  the user unit to roll back. On Mac restore
  `~/.local/state/install-doctor/ollama-admission-proxy.pre-edge-headers`
  to `~/.local/libexec/ollama-admission-proxy.mts` at mode 0700 and
  kickstart the existing LaunchAgent while drained.
  The hosted LiteLLM container still received three Cloudflare
  HTTP 403 challenges on the credential-free preflight. No hosted
  origin credentials were sent.

- [x] Advertise only the verified, approved per-host model subset through
  native and OpenAI-compatible model listing. The isolated fixture rejected
  duplicate and drifted approved entries and excluded a valid but unselected
  model. The macOS loopback canary against native Ollama listed only the
  selected embedding model on both routes. Adoption by the managed services
  and the hosted route remain separate verification.

  The enrolled Mac adopted revision `380630e4` after reporting no
  admitted requests or loaded models. The installed module SHA-256 is
  `0b3e4a3d50ed50109eecce064f1442712f8aff8106d6590db194cb71cd656d53`.
  Local and Cloudflare authenticated native and OpenAI model lists
  both returned the approved two-model subset. Anonymous lists
  returned 401. Admission reopened and a real authenticated edge
  embedding returned 768 dimensions. The local rollback file is
  `~/.local/state/install-doctor/ollama-admission.pre-380630e4`.
  Linux adoption and hosted LiteLLM access remain open.

- [x] Verify the two-slot admission boundary through Omen's real
  Tunnel after catalog attestation. On November 29 both legitimate
  requests completed, the third returned the origin's capacity
  HTTP 503, and loopback admission returned to zero. The first
  successful run completed requests at 40.768 and 40.855 seconds.
  The revised canary preflights loopback and Tunnel independently.
  Omen's Node bundled trust store returned
  `SELF_SIGNED_CERT_IN_CHAIN` during the Tunnel preflight. With
  `node --use-system-ca`, the exact revised canary verified TLS using
  the host trust store and passed again at 2.432 and 2.558 seconds.
  Hosted LiteLLM admission and coordination remain unverified.

- [x] Reverify two-slot admission on Legion and macOS after catalog
  attestation. On November 29 the first separate Tunnel attempts on
  both hosts observed two occupied slots and the expected excess
  request denial, but at least one accepted inference on each host
  did not complete successfully. The prior canary discarded the
  failure details. The revised canary reports sanitized per-request
  HTTP status or transport failure while preserving the deadline.

  The subsequent exact canary on Legion and the enrolled Mac, using
  their system trust stores, accepted and completed two requests,
  returned the origin's HTTP 503 on a third, and recovered to zero
  in flight. Legion's 192-token-bound requests completed in 2.212
  and 2.303 seconds. The AC-powered Mac's 48-token-bound requests
  completed in 19.577 and 19.592 seconds. The separate successful
  runs do not resolve the first-run completion failures or prove
  reliable cold concurrent completion. Hosted LiteLLM routing and
  coordination remain open.

### Cold concurrent admission, November 29, 2026

Both hosts reported zero resident models through native Ollama
immediately before the admission canary. Both proxies correctly
reported two in-flight requests and threaded the excess rejection
through their authenticated Tunnel. The AC-powered Mac completed
both 48-token requests in 42.582 and 42.742 seconds and returned
to zero in flight. On Legion both admitted requests hit the
48-second canary deadline. An independent post-deadline origin
probe returned HTTP 200 with zero in flight and capacity available.
Cold concurrent completion within this budget is therefore
unverified on Legion. Keep the limits and retain cold acceptance
as a separate gate before hosted routing.

A separate Legion stream started from zero resident models and
completed 12 tokens through the authenticated Tunnel. Response
headers arrived at 46.041 seconds, the first response bytes and
token at 46.243 seconds, and the final event at 47.674 seconds.
Ollama reported 23.151 seconds of model load time. The request
used zero keep-alive and NVIDIA memory returned to 14 MiB idle.
This demonstrates a successful cold single stream with little
margin under the concurrent canary deadline. It does not attribute
the remaining time to a single component or establish hosted
gateway timeout behavior. Do not advertise cold concurrent Legion
capacity to hosted callers without a separately verified warmup
policy or an end-to-end request budget that accommodates measured
cold behavior.

### Bounded Legion prewarm canary

The explicit `--prewarm` mode is scoped to Legion. It requires idle
admission in both views and zero native resident models, then sends
one authenticated loopback load-only request for the approved 7B model
with context 2,048, a 70-second deadline and 90-second keep-alive.
It confirms GPU residency and runs the normal authenticated Tunnel
capacity check under its independent 48-second deadline. The mode
has no scheduler or production routing side effect.

On November 29, the first isolated procedure loaded the model in
22.846 seconds with 4,643,283,270 bytes of reported VRAM. The two
accepted Tunnel requests completed in 26.434 and 26.522 seconds and
the third received the origin's HTTP 503. Admission returned to zero.

The exact canary revision repeated the result from zero resident
models. Load-only took 23.306 seconds. The two accepted requests
completed in 26.405 and 26.492 seconds, with peak two, excess HTTP
503, and zero in flight at completion. Run the checked-in script
with `node --use-system-ca check-ollama-admission-capacity.mjs --prewarm`
as the enrolled Legion origin user. A hosted readiness gate still
needs to verify its own authenticated transport, state and request
budget before promoting this result to production routing.

- [x] Fail the readiness preflight before sending the origin bearer
  when the approved URL does not return the expected anonymous origin
  denial. Fixtures covered HTTP 403, redirect, unexpected HTTP 200
  and an unrelated JSON HTTP 401 without an authenticated request.
  The complete reconciliation suite passed all 23 checks. On November
  29 the exact probe in the running LiteLLM container returned the
  credential-free HTTP 403 classification for all three origins.
  From Omen, the same probe reached its bearer boundary and passed
  both authorized admission and selected model checks. No hosted
  route or model was admitted.

  The catalog template's 45-second stream timeout is shorter than
  Legion's measured 46.243-second cold first token. The readiness
  probe alone does not establish the hosted request budget. Keep
  hosted cold admission gated on a warmup or independently validated
  timeout policy and the private-route acceptance.

- [x] Gate new gateway inference on macOS external power. The proxy
  samples native `pmset -g batt` with a 750 ms deadline and caches
  the result for two seconds. Battery power and unknown readings
  deny new requests and readiness. Existing upstream streams can
  finish and the native local Ollama API remains available. The
  integration fixture exercised battery and unknown readings,
  zero forwarded inference, AC recovery, and the existing stream,
  drain, catalog, and credential cases.

  On November 29 the initial activation probe returned 503 and
  automatically restored the previous module. The exact candidate
  then passed on a separate loopback port. A fresh drained activation
  with bounded readiness polling reached HTTP 200 on loopback and
  through the Mac's authenticated Tunnel while plugged in. Both
  anonymous requests returned 401. A real approved embedding through
  the Tunnel returned 768 dimensions. Installed SHA-256 is
  `ba0c9859c281416253b410fb4ba21fa82072dc536e34f9543ec85bb4c57d3458`.
  While drained, restore
  `~/.local/state/install-doctor/ollama-admission.pre-mac-power`
  to the live module at mode 0700 and restart the existing LaunchAgent
  to roll back. Physical unplug, sleep, thermal and metered-network
  transitions were not exercised.

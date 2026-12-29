# OnePrompt convergence host supervisor

install.doctor owns only the portable service-manager boundary. OnePrompt owns the controller machine interface and bounded worker; `@theme.tools/workflows` owns fenced SQLite state.

Pinned compatibility: OnePrompt `d9daa63d8ce05dd74d27370afd63ca8c8fefcedf`; machine-interface SHA-256 `a624ff2bcf571b2408a7f5e4715450c6196683bda08acfba229ddb00b0b49b36`; workflows `1.0.0` at SHA-256 `2e1090720858b33745456bb11d18166804c9e47ca76b228a5cad2020fec9007d`; state schema 2; service identity `tools.theme.oneprompt.converge`.

```bash
oneprompt-convergence-supervisor install --repo /absolute/oneprompt.site-2 \
  --machine-interface /absolute/controller-machine \
  --revision d9daa63d8ce05dd74d27370afd63ca8c8fefcedf
```

Install is byte-stable and inert. The controller executable receives `install|status|verify|pause|resume|stop --json --migration-mode safe|forbid`, reads `ONEPROMPT_CONVERGENCE_STATE_DIR`, and returns JSON. Only install may use safe migration. Pause/stop commit SQLite intent before manager termination. Start never clears durable intent; resume explicitly transitions to running after artifact and definition revalidation.

The generated launchd and systemd definitions pin the operator's conventional
`XDG_CACHE_HOME`, `XDG_CONFIG_HOME`, and `XDG_DATA_HOME` locations. This keeps
offline package verification attached to the same bounded pnpm metadata/cache
store after an interactive shell detaches; no credential value is copied into
the service definition.

Status keeps manager, worker, heartbeat, progress, checkpoint, blockers, budgets, and artifact evidence separate. `managerState: active` means a bounded worker is executing; `managerState: scheduled` means the canonical launchd job or systemd timer is loaded between invocations; `managerState: inactive` means no admitted schedule was observed. A scheduled service is healthy only with compatible artifacts, durable `running` intent, no current owner, and `workerLiveness: waiting`. Logs are diagnostic only. Uninstall removes only an unchanged adapter-managed definition and retains stopped state.

`adopt-plan` is read-only. `adopt` accepts only an inactive adapter-managed legacy definition, creates a permission-restricted recovery bundle, migrates through `scripts/convergence-machine.mjs`, retains the most restrictive intent, and installs the canonical definition inactive. `rollback` stops and unloads canonical state, verifies no owner, restores the recorded database/config/legacy definition, and leaves explicit stopped intent. Neither operation starts a service.

On macOS, an unmanaged but recognized canonical definition can be recovered
when its recorded checkout is missing. Pass the absent absolute checkout as
`--predecessor-repo` to `adopt` alongside the supported destination checkout,
machine interface, and revision. The adapter validates the replacement before
unloading the predecessor, retains the old definition for rollback, and leaves
the new definition inactive with stopped intent. If the predecessor fails to
unload, its definition stays in place.

```bash
bash -n home/dot_local/bin/executable_oneprompt-convergence-supervisor
bash scripts/test-oneprompt-convergence-supervisor.sh
npx openspec validate adopt-shared-oneprompt-convergence-controller --strict --no-interactive
```

Tests use disposable homes, a temporary git checkout, a fake controller, and fake launchd/systemd managers. They never inspect or mutate live state.

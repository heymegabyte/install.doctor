#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
fixture=$(cd "$fixture" && pwd -P)
trap 'rm -rf -- "$fixture"' EXIT
repo="$fixture/oneprompt"
mkdir -p "$repo/scripts" "$fixture/home" "$fixture/bin"
git -C "$repo" init -q
cat > "$repo/scripts/convergence-machine.mjs" <<'MACHINE'
#!/usr/bin/env node
if (process.argv[2] !== "install") process.exit(2);
console.log(JSON.stringify({ desiredMode: "idle" }));
MACHINE
printf '%s\n' '// inert fixture worker' > "$repo/scripts/convergence-worker.mjs"
printf '%s\n' '// fixture artifact verification seam' > "$repo/scripts/verify-convergence-artifact.mjs"
chmod +x "$repo/scripts/convergence-machine.mjs"
git -C "$repo" add scripts
git -C "$repo" -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm Fixture
revision=$(git -C "$repo" rev-parse HEAD)

cat > "$fixture/bin/systemctl" <<'MANAGER'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$MANAGER_CALLS"
exit 1
MANAGER
chmod +x "$fixture/bin/systemctl"
tool="$root/home/dot_local/bin/executable_oneprompt-convergence-supervisor"
adapter="$fixture/supervisor"
run() {
  HOME="$fixture/home" XDG_STATE_HOME="$fixture/home/state" PATH="$fixture/bin:$PATH" \
    ONEPROMPT_SUPERVISOR_MANAGER=systemd MANAGER_CALLS="$fixture/calls" \
    bash "$1" install --repo "$repo" --machine-interface "$repo/scripts/convergence-machine.mjs" --revision "$revision"
}
if run "$tool" > "$fixture/rejected.log" 2>&1; then
  printf 'Production supervisor accepted an unreviewed revision\n' >&2
  exit 1
fi
grep -Fq 'unsupported OnePrompt revision' "$fixture/rejected.log"
test ! -e "$fixture/calls"

# The isolated copy substitutes only the immutable revision so the renderer
# can be tested without private repository credentials.
sed "s/^oneprompt_revision=.*/oneprompt_revision=\"$revision\"/" "$tool" > "$adapter"
run "$adapter" >/dev/null
unit="$fixture/home/.config/systemd/user/tools.theme.oneprompt.converge.service"
timer="$fixture/home/.config/systemd/user/tools.theme.oneprompt.converge.timer"
grep -Fxq "WorkingDirectory=$repo" "$unit"
grep -Fxq 'OnUnitActiveSec=15min' "$timer"
grep -Fxq "configured_revision='$revision'" "$fixture/home/state/oneprompt-convergence/host-adapter/config"
test ! -e "$fixture/calls"
before=$(shasum -a 256 "$unit" "$timer")
run "$adapter" >/dev/null
test "$(shasum -a 256 "$unit" "$timer")" = "$before"
test ! -e "$fixture/calls" || ! grep -Eq 'enable|start|stop|daemon-reload' "$fixture/calls"
printf '%s\n' 'PASS supervisor revision rejection, systemd rendering, and inert reinstall'

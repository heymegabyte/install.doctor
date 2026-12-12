#!/usr/bin/env bash
# Weekly auto-update gate (the "cron that ensures everything is updated Monday at 2AM" ask, new-arc fire #198).
# Pure file assertions, no network, hermetic. Guards two coupled surfaces:
#   1. the crontab SOURCE (home/dot_config/crontab/config-user) carries a Monday-02:00 entry that runs update-system
#   2. the update-system SCRIPT it invokes is correct: no set -u unbound-var crash, no REMOVED package managers
#      (Nix + MacPorts were dropped fleet-wide per CLAUDE.md §7), and it keeps the host CURRENT (mise + chezmoi).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CRON="$ROOT/home/dot_config/crontab/config-user"
UPD="$ROOT/home/dot_local/bin/executable_update-system"

say() { command -v gum >/dev/null 2>&1 && gum style --foreground 51 -- "$*" || printf '\033[1;36m%s\033[0m\n' "$*"; }
pass() { command -v gum >/dev/null 2>&1 && gum style --foreground 46 -- "PASS $*" || printf '\033[1;32mPASS\033[0m %s\n' "$*"; P=$((P + 1)); }
fail() { command -v gum >/dev/null 2>&1 && gum style --foreground 196 -- "FAIL $*" || printf '\033[1;31mFAIL\033[0m %s\n' "$*"; F=$((F + 1)); }
skip() { command -v gum >/dev/null 2>&1 && gum style --foreground 214 -- "SKIP $*" || printf '\033[1;33mSKIP\033[0m %s\n' "$*"; }
P=0
F=0

say "weekly auto-update (Monday 02:00) + update-system hygiene"

# 1. crontab source present
if [ -f "$CRON" ]; then pass "crontab source present (home/dot_config/crontab/config-user)"; else fail "config-user missing ($CRON)"; fi

# 2. a Monday-02:00 weekly entry that runs update-system (minute=0 hour=2 dom=* mon=* dow=1=Monday).
#    The user asked for an exact "Monday at 2AM", so the schedule is pinned 0 2 * * 1.
if grep -qE '^0 2 \* \* 1[[:space:]].*update-system' "$CRON" 2>/dev/null; then
  pass "config-user has a Monday-02:00 entry invoking update-system (0 2 * * 1 … update-system)"
else
  fail "no Monday-02:00 update-system cron entry (want: 0 2 * * 1 … update-system)"
fi

# 3. update-system source present + bash -n clean
if [ -f "$UPD" ]; then
  pass "update-system source present"
  bash -n "$UPD" 2>/dev/null && pass "update-system bash -n clean" || fail "update-system bash -n failed"
else
  fail "update-system missing ($UPD)"
fi

# 4+5. set -u unbound-variable guard: the script runs `set -euo pipefail`, so a BARE "$DEBUG"/"$DEBUG_MODE"
#      (unset in a bare cron environment) aborts the ENTIRE update with "unbound variable". Must use :- defaults.
if grep -qE '\[ +-n +"\$DEBUG" +\]' "$UPD" 2>/dev/null; then
  fail "bare \"\$DEBUG\" under set -u — would crash update-system when DEBUG is unset (use \${DEBUG:-})"
else
  pass "no bare \"\$DEBUG\" (set -u safe — DEBUG default-expanded)"
fi
if grep -qE '\$\{DEBUG:-' "$UPD" 2>/dev/null && grep -qE '\$\{DEBUG_MODE:-' "$UPD" 2>/dev/null; then
  pass "DEBUG + DEBUG_MODE default-expanded (\${DEBUG:-} / \${DEBUG_MODE:-})"
else
  fail "DEBUG/DEBUG_MODE not default-expanded (set -u crash risk in a bare cron env)"
fi

# 6+7. NO removed package managers — Nix + MacPorts were dropped fleet-wide (CLAUDE.md §7). Retaining their
#      update calls is drift (they can never succeed; they imply the project still supports them).
if grep -qE 'nix-channel|updateNix' "$UPD" 2>/dev/null; then
  fail "update-system still references Nix (removed fleet-wide per CLAUDE.md §7) — drop updateNix"
else
  pass "no Nix update path (Nix removed fleet-wide)"
fi
if grep -qE 'updatePort|port sync' "$UPD" 2>/dev/null; then
  fail "update-system still references MacPorts (removed fleet-wide per CLAUDE.md §7) — drop updatePort"
else
  pass "no MacPorts update path (MacPorts removed fleet-wide)"
fi

# 8+9. keep the host CURRENT: mise owns version-managed runtimes (ADR 0003) + chezmoi pulls the latest
#      install.doctor config ("keep and automatically improve the project over time"). The update MUST cover both.
if grep -qE 'updateMise' "$UPD" 2>/dev/null && grep -qE 'mise upgrade' "$UPD" 2>/dev/null; then
  pass "update-system upgrades mise-managed runtimes (mise upgrade)"
else
  fail "update-system does not upgrade mise runtimes (add updateMise → mise upgrade)"
fi
if grep -qE 'updateChezmoi' "$UPD" 2>/dev/null && grep -qE 'chezmoi update' "$UPD" 2>/dev/null; then
  pass "update-system pulls+applies the latest config (chezmoi update) — host self-improves over time"
else
  fail "update-system does not run chezmoi update (add updateChezmoi → chezmoi update)"
fi

# 9.5. Alpine must actually UPGRADE, not just index-sync (#267). On Alpine, `apk update` only refreshes the
#      package index — `apk upgrade` is what upgrades installed packages (apt separates these too: updateAptGet
#      runs `apt-get update` THEN `apt-get upgrade -y`). update-system ran `apk update` ALONE, so the Monday-02:00
#      cron on a supported Alpine fleet role (CLAUDE.md §2) refreshed the index but NEVER upgraded packages — the
#      prompt's "ensures EVERYTHING is updated" silently broken on Alpine. (dnf/pacman/zypper upgrade in one verb.)
if grep -qE 'apk upgrade' "$UPD" 2>/dev/null; then
  pass "update-system actually UPGRADES Alpine packages (apk upgrade — not just the apk-update index sync)"
else
  fail "update-system runs only 'apk update' (index sync) — add 'apk upgrade' so the Monday cron actually upgrades Alpine packages (the prompt's 'everything updated')"
fi

# 9.6 (#275). The cron must UPDATE what the lazy-installer INSTALLS with. The cnf hook (__cnf_pref) resolves a
#      missing CLI via the OS manager FIRST, then the language managers go/cargo/npm/pipx/pip/gem. The OS managers
#      + mise + flatpak/snap are updated above — but a tool lazy-installed via `npm -g` / `uv tool` / `gem` was NEVER
#      kept current, so the prompt's "ensures EVERYTHING is updated" silently missed the language managers (same
#      install-vs-update contract class as #267's apk-in-cron). npm/uv/gem each have a CLEAN, non-interactive
#      update-ALL safe for the unattended Monday-02:00 cron (npm update -g / uv tool upgrade --all / gem update);
#      cargo + go are INTENTIONALLY omitted (no safe unattended update-all — cargo needs the cargo-update crate,
#      `go install` re-fetches per-binary), and pip --user upgrade-all is too fragile to run unattended.
langmiss=""
{ grep -qE 'updateNpm\(\) \{' "$UPD" && grep -qE 'npm update -g' "$UPD"; } || langmiss="$langmiss npm"
{ grep -qE 'updateUvTools\(\) \{' "$UPD" && grep -qE 'uv tool upgrade --all' "$UPD"; } || langmiss="$langmiss uv"
{ grep -qE 'updateGem\(\) \{' "$UPD" && grep -qE 'gem update' "$UPD"; } || langmiss="$langmiss gem"
if [ -z "$langmiss" ]; then
  pass "update-system keeps lazy-installed language-manager tools current (npm -g / uv tool / gem update — matches the cnf hook's install path)"
else
  fail "update-system does NOT update lazy-install language managers ($langmiss) — a tool installed via the cnf hook's npm/uv/gem path is never kept current by the Monday cron"
fi

# 9.7 (#306). The CORE OS package managers install.doctor PRIMARILY installs through (CLAUDE.md §2 fleet +
#      §7 Homebrew-primary: macOS=brew, Ubuntu/Debian=apt, Fedora=dnf, Arch=pacman, openSUSE=zypper; apk is
#      gated by #9.5) must each be DEFINED **and** DISPATCHED. #8/#9/#9.5/#9.6 explicitly guard
#      mise/chezmoi/apk/npm/pipx/gem and #10 guards invoked→defined — but NOTHING asserted the primary OS
#      managers are invoked AT ALL, so dropping updateBrew (install.doctor's primary installer, §7) would pass
#      every existing check while silently ending Homebrew updates across the whole macOS fleet: the exact
#      "ensures EVERYTHING is updated" regression. Each must have a `updateX() {` definition AND an indented
#      dispatch line (bare in the DEBUG-sync block, ` &` in the parallel block).
osmiss=""
for pm in Brew:brew AptGet:apt Dnf:dnf Pacman:pacman Zypper:zypper; do
  fn="update${pm%%:*}"
  { grep -qE "^${fn}\(\) \{" "$UPD" && grep -qE "^[[:space:]]+${fn}( &)?$" "$UPD"; } || osmiss="$osmiss ${pm##*:}"
done
if [ -z "$osmiss" ]; then
  pass "update-system defines + dispatches every core OS package manager (brew/apt/dnf/pacman/zypper — the fleet's primary installers per CLAUDE.md §2/§7)"
else
  fail "update-system is MISSING a core OS package-manager updater ($osmiss) — the Monday-02:00 'everything updated' promise silently skips it on that fleet role"
fi

# 10. every updateX invoked in a dispatch branch must be DEFINED (no orphan call after the Nix/Port removal).
missing=""
for fn in $(grep -oE 'update[A-Z][A-Za-z]+' "$UPD" 2>/dev/null | sort -u); do
  grep -qE "^${fn}\(\) \{" "$UPD" 2>/dev/null || missing="$missing $fn"
done
if [ -z "$missing" ]; then
  pass "every invoked update* function is defined (no orphan call left by the Nix/MacPorts removal)"
else
  fail "orphan update* call(s) with no definition:$missing"
fi

# 10.6 (#279). The crontab PATH line is LOAD-BEARING: cron runs with a minimal environment, so the Monday-02:00
#      update job resolves `update-system` (+ every lazy-installed CLI) ONLY via this PATH. It must (a) include
#      ~/.local/bin (where update-system lives — drop it and the cron silently no-ops `command -v update-system`)
#      and (b) have NO DUPLICATE components (the prompt's "ensure there is no duplicate code" — a literal dup in a
#      committed config). Deduping preserves first-occurrence order → identical PATH resolution.
pathline="$(grep -E '^PATH=' "$CRON" 2>/dev/null | head -1)"
if [ -n "$pathline" ]; then
  comps="$(printf '%s' "${pathline#PATH=}" | tr ':' '\n' | grep -v '^$')"
  dups="$(printf '%s\n' "$comps" | sort | uniq -d | tr '\n' ' ' | sed 's/ *$//')"
  [ -z "$dups" ] && pass "crontab PATH has no duplicate components (no-duplicate-code)" || fail "crontab PATH has DUPLICATE components: $dups — dedupe the PATH= line (prompt: ensure no duplicate code)"
  printf '%s\n' "$comps" | grep -qF '.local/bin' && pass "crontab PATH includes ~/.local/bin (cron can resolve update-system + lazy-installed CLIs)" || fail "crontab PATH MISSING ~/.local/bin — the Monday-02:00 cron can't resolve update-system"
else
  fail "crontab has no PATH= line — cron's minimal env won't resolve user-installed tools (update-system)"
fi

# 10.6b (#282). The SIBLING system crontab (config-system — root's crontab, runs the autorestic backup) carried
#      the SAME PATH dup: #279 deduped config-user but MISSED config-system, which still listed `/usr/local/bin`
#      + `/usr/local/sbin` twice. Guard BOTH crontabs so the "no duplicate code" invariant can't drift in either.
CRON_SYS="$ROOT/home/dot_config/crontab/config-system"
if [ -f "$CRON_SYS" ]; then
  sysdups="$(grep -E '^PATH=' "$CRON_SYS" | head -1 | sed 's/^PATH=//' | tr ':' '\n' | grep -v '^$' | sort | uniq -d | tr '\n' ' ' | sed 's/ *$//')"
  [ -z "$sysdups" ] && pass "config-system crontab PATH has no duplicate components (no-duplicate-code — #282 sibling of #279)" || fail "config-system crontab PATH has DUPLICATE components: $sysdups — dedupe it (the #279 fix missed this sibling crontab)"
else
  skip "config-system crontab not present — skipping sibling PATH-dup check"
fi

# 10.7 (#281). exports.sh (rendered from exports.sh.tmpl) is SOURCED by the Monday-02:00 update job (line 6:
#      `. "$HOME/.config/shell/exports.sh"; update-system`) + 2 other crons. Sourcing a file with a TOP-LEVEL
#      `exit` KILLS the cron shell → update-system never runs; a top-level `set -e`/`set -u` MUTATES it → a later
#      unset var / non-zero aborts the whole job. cron is minimal + unattended, so this SHARED dep must be
#      source-safe — a single bad edit here silently kills EVERY cron that sources it. Column-0 match = top-level
#      (a function's internal `exit`/`set` is indented). Static checks + a render+parse when chezmoi is present.
EXPORTS="$ROOT/home/dot_config/shell/exports.sh.tmpl"
if [ -f "$EXPORTS" ]; then
  exmiss=""
  grep -qE '^exit( |$)' "$EXPORTS" && exmiss="$exmiss top-level-exit"
  grep -qE '^set -e|^set -o errexit' "$EXPORTS" && exmiss="$exmiss top-level-set-e"
  grep -qE '^set -u|^set -o nounset' "$EXPORTS" && exmiss="$exmiss top-level-set-u"
  [ -z "$exmiss" ] && pass "cron-sourced exports.sh has no source-shell-killing top-level construct (no exit/set -e/set -u — the Monday cron's sourced dep is safe)" || fail "exports.sh has a cron-shell-HOSTILE top-level construct ($exmiss) — sourcing it would kill/abort the Monday-02:00 update job + every other cron that sources it"
  if command -v chezmoi >/dev/null 2>&1; then
    _exr="$(mktemp)"
    if chezmoi --config "$ROOT/scripts/fixtures/chezmoi-unprovisioned.toml" -S "$ROOT/home" execute-template < "$EXPORTS" > "$_exr" 2>/dev/null && bash -n "$_exr" 2>/dev/null; then
      pass "exports.sh.tmpl renders (chezmoi) + the result parses (bash -n) — crons can source it cleanly"
    else
      fail "exports.sh.tmpl fails to render or parse — a broken exports.sh breaks EVERY cron that sources it"
    fi
    command rm -f "$_exr" 2>/dev/null
  else
    skip "exports.sh render check — chezmoi not installed"
  fi
else
  skip "exports.sh.tmpl not found — skipping cron-sourced-file safety check"
fi

# 12 (#294). INSTALL idempotency — the Monday-02:00 entry only fires if the crontab is actually LOADED, and
#      loaded IDEMPOTENTLY. run_after_01 installs it via `crontab < config-user` (+ `sudo crontab < config-system`),
#      a redirect-REPLACE: a re-provision overwrites the crontab wholesale, so the entry is never DUPLICATED. A
#      dup-prone append (`(crontab -l; cat config-user) | crontab -`) would re-add it every run → update-system
#      fires N times after N provisions. Lock the replace-load so a future edit can't silently switch to an append.
#      (The install itself is host-gated; this asserts the MECHANISM in the deployed run_after_01.)
INST="$ROOT/home/.chezmoiscripts/universal/run_after_01-pre-install.sh.tmpl"
if [ ! -f "$INST" ]; then
  skip "run_after_01 not present — skipping crontab-install idempotency check"
elif grep -qE 'crontab <[^|]*config-user' "$INST" && grep -qE 'sudo crontab <[^|]*config-system' "$INST" && ! grep -qE '\|[[:space:]]*(sudo[[:space:]]+)?crontab[[:space:]]+-' "$INST"; then
  pass "run_after_01 installs both crontabs via 'crontab < file' (idempotent REPLACE, no '| crontab -' append — re-provision never duplicates the Monday-02:00 entry)"
else
  fail "run_after_01 does not load the crontab via an idempotent 'crontab < config-user/config-system' replace, or uses a dup-prone '| crontab -' append — the Monday-02:00 cron may mis-install or DUPLICATE on re-provision"
fi

# 11. shellcheck clean (defensive; skip if unavailable)
if command -v shellcheck >/dev/null 2>&1; then
  shellcheck -S warning "$UPD" >/tmp/update-system-sc.log 2>&1 && pass "update-system shellcheck clean" || { fail "update-system shellcheck findings"; tail -6 /tmp/update-system-sc.log 2>/dev/null; }
else
  skip "shellcheck not installed"
fi

say "update-cron: $P passed, $F failed"
[ "$F" -eq 0 ]

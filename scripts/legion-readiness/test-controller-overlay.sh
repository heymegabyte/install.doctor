#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
# shellcheck source=scripts/legion-readiness/controller-overlay.sh
source ./controller-overlay.sh
# shellcheck source=scripts/legion-readiness/controller-launch.sh
source ./controller-launch.sh

rejectOverlay() {
  if "$@" >/dev/null 2>&1; then
    printf 'Unexpected successful check\n' >&2
    return 1
  fi
}

testControllerOverlay() {
  local good wrong
  root=$(mktemp -d)
  root=$(realpath "$root")
  trap 'rm -f "$root"/{alias,old,started,one,two,one.js,two.js,issues.js,routines.js};rmdir "$root"' EXIT
  printf 'test\n' >"$root/one"
  good=$(openssl dgst -sha256 "$root/one" | awk '{print $NF}')
  wrong=$(printf '%064d' 0)
  overlayInputs --check "$good" "$wrong"
  overlayInputs --run "$good" "$wrong"
  rejectOverlay overlayInputs --run "$good" "$good"
  rejectOverlay overlayInputs --other "$good" "$wrong"
  rejectOverlay overlayInputs --check "$good!" "$wrong"
  rejectOverlay overlayInputs --run "$good"
  rejectOverlay overlayInputs --check "$good" "$wrong" extra
  rejectOverlay ./controller-overlay.sh
  rejectOverlay ./controller-overlay.sh --run
  rejectOverlay ./controller-overlay.sh --check "$good" "$wrong"
  rejectOverlay ./controller-launch.sh --run "$good" "$wrong"
  if [[ $(uname -s) != Linux ]]; then
    printf 'Input checks passed. Linux namespace checks skipped.\n'
    trap - EXIT
    rm -f "$root/one"
    rmdir "$root"
    return
  fi
  overlayFile "$root/one" "$good" 600
  rejectOverlay overlayFile "$root/one" "$wrong" 600
  rejectOverlay overlayFile "$root/one" "$good" 700
  rejectOverlay overlayFile "$root/one" "$good" 600 "$((EUID + 1))"
  ln -s "$root/one" "$root/alias"
  rejectOverlay overlayFile "$root/alias" "$good" 600
  rejectOverlay overlayFile "$root/./one" "$good" 600
  ln "$root/one" "$root/old"
  rejectOverlay overlayFile "$root/one" "$good" 600
  rm "$root/old"
  printf 'drift' >>"$root/one"
  rejectOverlay overlayFile "$root/one" "$good" 600
  printf 'test\n' >"$root/one"
  printf 'second\n' >"$root/two"
  local second
  second=$(sha256sum "$root/two" | cut -d' ' -f1)
  printf 'base1' >"$root/issues.js"
  printf 'base2' >"$root/routines.js"
  # Reproduce a same-inode change between preflight and the actual launch.
  # The second namespace must reject it before any child process starts.
  (
    exec 4<"$root/one" 5<"$root/two"
    checkControllerMounts "$root" "$good" "$second"
    printf 'changed after preflight' >"$root/one"
    rejectOverlay /usr/bin/bwrap --bind / / --dev /dev "${overlayMounts[@]}" -- "${overlayGuard[@]}" /usr/bin/touch "$root/started"
    [[ ! -e $root/started ]]
  )
  printf 'test\n' >"$root/one"
  (
    exec 4<"$root/one" 5<"$root/two"
    checkControllerMounts "$root" "$good" "$second"
    /usr/bin/bwrap --bind / / --dev /dev "${overlayMounts[@]}" -- "${overlayGuard[@]}" /usr/bin/touch "$root/started"
    [[ -f $root/started ]]
  )
  rm "$root/started"
  rejectOverlay checkControllerMounts "$root" "$good" "$wrong" 4<"$root/one" 5<"$root/two"
  rejectOverlay checkControllerMounts "$root" "$second" "$good" 4<"$root/one" 5<"$root/two"
  [[ $(cat "$root/issues.js") == base1 && $(cat "$root/routines.js") == base2 ]]
  printf 'Host inputs, drift, permissions and isolated mounts passed.\n'
  trap - EXIT
  rm -f "$root"/{one,two,alias,issues.js,routines.js}
  rmdir "$root"
}
testControllerOverlay

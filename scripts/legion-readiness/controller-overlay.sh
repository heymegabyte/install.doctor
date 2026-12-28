#!/bin/bash
# Installed beside the reviewed launcher. The release files are private.
set -euo pipefail
umask 077

overlayInputs() {
  [[ $# == 3 ]] && [[ $1 == --check || $1 == --run ]] &&
    [[ $2 =~ ^[a-f0-9]{64}$ && $3 =~ ^[a-f0-9]{64}$ && $2 != "$3" ]]
}

overlayFile() {
  local file=$1 digest=$2 mode=$3 uid=${4:-$EUID}
  [[ -f $file && ! -L $file && $(realpath -e -- "$file") == "$file" &&
  $(stat -Lc '%u:%a:%h' -- "$file") == "$uid:$mode:1" &&
  $(sha256sum -- "$file") == "$digest  $file" ]]
}

overlayMain() {
  if [[ $# == 2 ]]; then
    set -- --check "$@"
  fi
  overlayInputs "$@" || return 64
  local mode=$1 issueDigest=$2 routineDigest=$3 releases directory launcher base target
  [[ $HOME == /home/ubuntu && $EUID == 1000 && $(/usr/bin/id -un) == ubuntu && $(/usr/bin/hostname -s) == legion ]]
  releases=$HOME/.local/share/paperclip-cutover/releases
  directory=$(dirname -- "${BASH_SOURCE[0]}")
  [[ $directory == "$releases/ceo-${issueDigest:0:12}-${routineDigest:0:12}" ]]
  [[ $(realpath -e -- "$directory") == "$directory" && $(stat -Lc '%u:%a' -- "$directory") == "$EUID:700" ]]
  [[ -f $directory/controller-overlay.sh && ! -L $directory/controller-overlay.sh &&
    $(stat -Lc '%u:%a:%h' -- "$directory/controller-overlay.sh") == "$EUID:700:1" ]]

  base=$HOME/.paperclip/cli/installs/npm/2026.1207.0
  [[ $(realpath -e -- "$HOME/.paperclip/cli/current") == "$base" ]]
  target=$base/node_modules/@paperclipai/server/dist/services
  overlayFile "$target/issues.js" f4d40f867ba76919ef41ec95b91b5fc8ad2f6f1ce29a872fffc96c45871114f5 600
  overlayFile "$target/routines.js" d4e694ed7ef944c4a4743c6a697c025210cc6d1c254a0214600fb5655d551401 600
  overlayFile "$releases/6e2b19da/controller-launch.sh" f313076abb6b323615f6028f552c77230fca488b6731df096fa9524b6d3bd6dc 700

  launcher=$directory/controller-launch.sh
  overlayFile "$launcher" 5d5e1ada1cf0de61c0ad0a57264c9539070917178df6588085f1b88a7c0b0729 700
  overlayFile "$directory/issues.js" "$issueDigest" 400
  overlayFile "$directory/routines.js" "$routineDigest" 400
  # shellcheck source=scripts/legion-readiness/controller-launch.sh
  source "$launcher"
  controllerWithNamespace "$mode" "$target" "$issueDigest" "$routineDigest" \
    4<"$directory/issues.js" 5<"$directory/routines.js"
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  overlayMain "$@"
fi

#!/bin/bash
# The configured Paperclip service on Legion. Default to a read-only preflight.
set -euo pipefail
umask 077
readonly PACKAGE_FILE=/usr/lib/systemd/ssh_config.d/20-systemd-ssh-proxy.conf
readonly SSH_INCLUDE=/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf
readonly RESOLVER="$HOME/.config/fleet-dns/resolv.conf"
validControllerAccount() {
  [[ $1 == "legion" && $2 == "ubuntu" && $3 == "1000" ]]
}
validControllerFile() {
  [[ $1 == '0:0:644' && $2 == "$PACKAGE_FILE" ]]
}
writeControllerResolver() {
  printf '%s\n' 'nameserver 127.0.2.2' 'nameserver 127.0.2.3' 'options trust-ad'
}
checkControllerResolver() {
  [[ -f $1 && ! -L $1 ]] && writeControllerResolver | cmp -s - "$1"
}
controllerMain() {
  local mode=${1:---check}
  if [[ $# -gt 1 || ($mode != --check && $mode != --run) ]]; then
    printf 'Expected --check or --run\n' >&2
    return 64
  fi
  controllerWithNamespace "$mode"
}
# Called only with the two already verified release descriptors. Reopen them
# for preflight so the controller receives the same files at offset zero.
checkControllerMounts() {
  local serviceDir=$1
  overlayMounts=(--perms 0400 --ro-bind-data 4 "$serviceDir/issues.js"
    --perms 0400 --ro-bind-data 5 "$serviceDir/routines.js")
  # The inner shell receives fixed positional arguments inside its own namespace.
  # shellcheck disable=SC2016
  overlayGuard=(/bin/bash -euc '
    for target in issues.js routines.js; do
      flags=$(/usr/bin/findmnt -n -o VFS-OPTIONS --mountpoint "$1/$target")
      [[ ,$flags, == *,ro,* ]]
    done
    printf "%s  %s/issues.js\n%s  %s/routines.js\n" "$2" "$1" "$3" "$1" | /usr/bin/sha256sum --check --status
    shift 3
    exec "$@"
  ' verify "$1" "$2" "$3")
  /usr/bin/bwrap --bind / / --dev /dev "${overlayMounts[@]}" -- "${overlayGuard[@]}" /usr/bin/true \
    4</proc/self/fd/4 5</proc/self/fd/5
}
controllerWithNamespace() {
  local mode=$1 dnsTarget hostPolicy isolatedPolicy
  local -a overlayMounts=() overlayGuard=()
  [[ ($# == 1 || $# == 4) && ($mode == --check || $mode == --run) ]] || return 64
  validControllerAccount "$(/usr/bin/hostname -s)" "$(/usr/bin/id -un)" "$EUID"
  [[ -L $SSH_INCLUDE && ! -L $PACKAGE_FILE && -f $PACKAGE_FILE ]]
  validControllerFile "$(stat -Lc '%u:%g:%a' "$SSH_INCLUDE")" "$(realpath -e "$SSH_INCLUDE")"
  [[ $(stat -Lc '%u:%a' "$RESOLVER") == "$EUID:600" ]]
  checkControllerResolver "$RESOLVER"
  dnsTarget=$(realpath -e /etc/resolv.conf)
  [[ $dnsTarget == /run/systemd/resolve/stub-resolv.conf ]]
  local -a ns=(/usr/bin/bwrap --bind / / --dev /dev
    --ro-bind "$RESOLVER" "$dnsTarget"
    --perms 0444 --ro-bind-data 3 "$PACKAGE_FILE")
  local -a client=(/usr/bin/ssh -G -o BatchMode=yes -o StrictHostKeyChecking=yes ubuntu@10.0.0.143)
  # Do not print the client configuration. Compare the complete effective policies.
  hostPolicy=$("${client[@]}" </dev/null | sha256sum)
  isolatedPolicy=$("${ns[@]}" -- "${client[@]}" 3<"$PACKAGE_FILE" </dev/null | sha256sum)
  [[ -n $hostPolicy && $hostPolicy == "$isolatedPolicy" ]]
  "${ns[@]}" -- /usr/bin/cmp -s "$SSH_INCLUDE" - 3<"$PACKAGE_FILE" <"$PACKAGE_FILE"
  if [[ $# == 4 ]]; then
    checkControllerMounts "$2" "$3" "$4" || return 1
    # Check the final copies in the exact namespace used by the controller.
    ns+=("${overlayMounts[@]}" -- "${overlayGuard[@]}")
  else
    ns+=(--)
  fi
  if [[ $mode == --check ]]; then
    "${ns[@]}" /usr/bin/timeout 8 /usr/bin/getent ahostsv4 llm.megabyte.space 3<"$PACKAGE_FILE" >/dev/null
    printf 'Legion SSH policy, package content and resolver check passed\n'
    return 0
  fi
  LITELLM_API_KEY=$("$HOME/.local/bin/get-secret" LITELLM_API_KEY)
  [[ -n $LITELLM_API_KEY ]]
  export LITELLM_API_KEY
  exec "${ns[@]}" "$HOME/.local/bin/paperclipai" run --instance default 3<"$PACKAGE_FILE"
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  controllerMain "$@"
fi

#!/usr/bin/env bash
# Exercise the provisioning hook without a daemon, network, or elevated privileges.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
hook="$root/home/.chezmoiscripts/universal/run_after_23-glusterfs-peer.sh.tmpl"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
export LOG="$fixture/log" JOINED="$fixture/joined"
export PATH="$fixture:$PATH"
export INSTALL_DOCTOR_GLUSTER_JOIN=1 PUBLIC_SERVICES_DOMAIN=storage.example
export INSTALL_DOCTOR_ENGINE_OWNS_POST_INSTALL=0

cat >"$fixture/uname" <<'STUB'
#!/usr/bin/env bash
echo "${TEST_OS:-Linux}"
STUB
cat >"$fixture/hostname" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  -I) echo '192.0.2.1' ;;
  -s) echo 'local' ;;
  -f) echo 'LOCAL.Storage.Example' ;;
esac
STUB
cat >"$fixture/getent" <<'STUB'
#!/usr/bin/env bash
if [[ "$2" == alias.storage.example ]]; then
  echo '192.0.2.1 STREAM alias.storage.example'
else
  echo '192.0.2.2 STREAM seed.storage.example'
fi
STUB
cat >"$fixture/dig" <<'STUB'
#!/usr/bin/env bash
printf 'dig %s\n' "$*" >>"$LOG"
printf ';; ->>HEADER<<- opcode: QUERY, status: %s, id: 1\n' "${DNS_STATUS:-NOERROR}"
if [[ "${DNS_STATUS:-NOERROR}" == NOERROR ]]; then
  cat <<'RECORDS'
_glusterfs._tcp.storage.example. 60 IN SRV 0 0 24007 .
_glusterfs._tcp.storage.example. 60 IN SRV 1 0 1234 wrong-port.storage.example.
_glusterfs._tcp.storage.example. 60 IN SRV 2 0 24007 local.storage.example.
_glusterfs._tcp.storage.example. 60 IN SRV 3 0 24007 alias.storage.example.
_glusterfs._tcp.storage.example. 60 IN SRV 10 0 24007 failed.storage.example.
_glusterfs._tcp.storage.example. 60 IN SRV 11 0 24007 FAILED.storage.example.
_glusterfs._tcp.storage.example. 60 IN SRV 20 0 24007 seed.storage.example.
RECORDS
fi
STUB
cat >"$fixture/sudo" <<'STUB'
#!/usr/bin/env bash
[[ "$1" == -n ]] || exit 1
shift
exec "$@"
STUB
cat >"$fixture/gluster" <<'STUB'
#!/usr/bin/env bash
case "$1 $2" in
  'pool list')
    [[ "${POOL_STATE:-}" != unreadable ]] || exit 1
    printf 'UUID Hostname State\nlocal-uuid localhost Connected\n'
    if [[ -f "$JOINED" || "${POOL_STATE:-}" == disconnected ]]; then
      printf 'remote-uuid seed.storage.example %s\n' "${POOL_STATE:-Connected}"
    fi
    ;;
  'peer probe')
    printf 'probe %s\n' "$3" >>"$LOG"
    if [[ "$3" != seed.storage.example || "${FAIL_ALL:-0}" == 1 ]]; then
      exit 1
    fi
    touch "$JOINED"
    ;;
  *) exit 1 ;;
esac
STUB
chmod +x "$fixture"/{uname,hostname,getent,dig,sudo,gluster}

: >"$LOG"
INSTALL_DOCTOR_GLUSTER_JOIN=0 bash "$hook"
INSTALL_DOCTOR_ENGINE_OWNS_POST_INSTALL=1 bash "$hook"
TEST_OS=Darwin bash "$hook"
POOL_STATE=disconnected bash "$hook"
[[ ! -s "$LOG" ]]

if POOL_STATE=unreadable bash "$hook" 2>"$fixture/errors"; then
  echo 'Unreadable pool must fail closed.' >&2
  exit 1
fi
[[ ! -s "$LOG" ]]

DNS_STATUS=NXDOMAIN bash "$hook"
if DNS_STATUS=SERVFAIL bash "$hook" 2>"$fixture/errors"; then
  echo 'Resolver failures must be reported.' >&2
  exit 1
fi
[[ "$(wc -l <"$LOG")" -eq 2 ]]
if grep -q '^probe ' "$LOG"; then
  echo 'Negative and failed DNS results must never trigger a probe.' >&2
  exit 1
fi

: >"$LOG"
if FAIL_ALL=1 bash "$hook" 2>"$fixture/errors"; then
  echo 'Exhausting the discovered seeds must fail.' >&2
  exit 1
fi
[[ ! -f "$JOINED" ]]
: >"$LOG"
bash "$hook"
bash "$hook"
diff -u - "$LOG" <<'EXPECTED'
dig +tries=1 +time=3 +noall +comments +answer SRV _glusterfs._tcp.storage.example.
probe failed.storage.example
probe seed.storage.example
EXPECTED
echo 'GlusterFS peer-join cases passed.'

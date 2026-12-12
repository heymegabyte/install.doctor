#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOOK="$ROOT/home/dot_local/bin/post-installx/executable_post-hishtory.sh"
TMP="$(mktemp -d)"
unset HISHTORY_PATH XDG_CONFIG_HOME
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin" "$TMP/home/.hishtory"

cat > "$TMP/bin/hishtory" <<'SH'
#!/usr/bin/env bash
: > "$HISHTORY_EXECUTED"
exit 99
SH
cat > "$TMP/bin/get-secret" <<'SH'
#!/usr/bin/env bash
: > "$SECRET_READ"
printf '%s\n' 'fixture-secret-that-must-not-be-read'
SH
chmod 0700 "$TMP/bin/hishtory" "$TMP/bin/get-secret"

if HOME="$TMP/home" PATH="$TMP/bin:/usr/bin:/bin" HISHTORY_EXECUTED="$TMP/executed" SECRET_READ="$TMP/secret-read" \
  bash "$HOOK"; then
  printf '%s\n' 'uninitialized hook incorrectly reported success' >&2
  exit 1
else
  test "$?" -eq 20
fi
test ! -e "$TMP/executed"
test ! -e "$TMP/secret-read"

: > "$TMP/home/.hishtory/.hishtory.db"
HOME="$TMP/home" PATH="$TMP/bin:/usr/bin:/bin" HISHTORY_EXECUTED="$TMP/executed" SECRET_READ="$TMP/secret-read" \
  bash "$HOOK"
test ! -e "$TMP/executed"
test ! -e "$TMP/secret-read"

! rg -q '\$\(get-secret|HISHTORY_SECRET|^[[:space:]]*hishtory init' "$HOOK"
printf '%s\n' 'hishtory-secret-boundary: 7 passed, 0 failed'

# Configured history is detected without running hiSHtory or reading secrets.
mkdir -p "$TMP/home/.config/hishtory"
: > "$TMP/home/.config/hishtory/.hishtory.db"
HOME="$TMP/home" HISHTORY_PATH=.config/hishtory PATH="$TMP/bin:/usr/bin:/bin" \
  HISHTORY_EXECUTED="$TMP/executed" SECRET_READ="$TMP/secret-read" bash "$HOOK"
test ! -e "$TMP/executed"
test ! -e "$TMP/secret-read"

# Isolate the profile segment so the fixture uses no unrelated shell setup.
sed -n '/^# hiSHtory resolves HISHTORY_PATH/,/^export HSTR_CONFIG/{ /^export HSTR_CONFIG/d; p; }' \
  "$ROOT/home/dot_config/shell/exports.sh.tmpl" > "$TMP/path.sh"
mkdir -p "$TMP/fresh"
HOME="$TMP/fresh" bash -c '. "$1"; test "$HISHTORY_PATH" = .config/hishtory' sh "$TMP/path.sh"
HOME="$TMP/fresh" HISHTORY_PATH="$TMP/fresh/custom" bash -c '. "$1"; test "$HISHTORY_PATH" = custom' sh "$TMP/path.sh"
HOME="$TMP/home" bash -c '. "$1"; test -z "${HISHTORY_PATH:-}"' sh "$TMP/path.sh"
HOME="$TMP/fresh" XDG_CONFIG_HOME="$TMP/external" bash -c '. "$1"; test -z "${HISHTORY_PATH:-}"' sh "$TMP/path.sh"
printf '%s\n' 'PASS hiSHtory relative, configured, legacy, and external-XDG paths'

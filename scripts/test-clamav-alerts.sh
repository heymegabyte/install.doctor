#!/usr/bin/env bash
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
clamav="$repo/home/dot_config/system/etc/clamav"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

export SMTP_TEST_DIR="$work"
export PATH="$work:$PATH"
fixture_key=SG.fixture-key
sed "s|^config=/etc/clamav/alert-smtp.conf$|config=$work/smtp.conf|" \
  "$clamav/executable_clamav-email" > "$work/clamav-email"
chmod +x "$work/clamav-email"

cat > "$work/curl" <<'MOCK'
#!/bin/bash
set -eu
[[ "$1" == --disable && "$2" == --config ]]
cat "$3" > "$SMTP_TEST_DIR/curl.conf"
printf '%s\n' "$@" > "$SMTP_TEST_DIR/arguments"
cat > "$SMTP_TEST_DIR/message"
exit "${SMTP_TEST_EXIT:-0}"
MOCK
chmod +x "$work/curl"

"$work/clamav-email" detection 2>"$work/log"
grep -q 'SMTP is not configured' "$work/log"
[[ ! -e "$work/message" ]]

umask 077
printf '%s\n' alerts@example.test security@example.test "$fixture_key" > "$work/smtp.conf"
chmod 0644 "$work/smtp.conf"
if "$work/clamav-email" detection 2>"$work/log"; then
  printf 'Expected unsafe permissions to fail\n' >&2
  exit 1
fi
grep -q 'unsafe SMTP configuration permissions' "$work/log"
[[ ! -e "$work/message" ]]
chmod 0640 "$work/smtp.conf"
for event in detection freshclam-error quarantine; do
  case "$event" in
    detection) subject='ClamAV detection' ;;
    freshclam-error) subject='FreshClam update failed' ;;
    quarantine) subject='ClamAV quarantine directory changed' ;;
  esac
  CLAM_VIRUSEVENT_VIRUSNAME='Synthetic.Signature' "$work/clamav-email" "$event"
  grep -Fqx 'user = "apikey:SG.fixture-key"' "$work/curl.conf"
  grep -Fxq -- '--ssl-reqd' "$work/arguments"
  grep -Fxq 'smtp://smtp.sendgrid.net:587' "$work/arguments"
  grep -Fq "Subject: $subject" "$work/message"
  if [[ "$event" == detection ]]; then
    grep -Fq 'Signature: Synthetic.Signature' "$work/message"
  fi
done

if SMTP_TEST_EXIT=67 "$work/clamav-email" freshclam-error 2>"$work/log"; then
  echo 'Expected a delivery failure' >&2
  exit 1
fi
grep -q 'delivery failed for freshclam-error' "$work/log"
if grep -Fq "$fixture_key" "$work/arguments" "$work/message" "$work/log"; then
  echo 'SMTP key escaped the transport configuration' >&2
  exit 1
fi

rm "$work/message"
printf '%s\n' 'invalid address' security@example.test "$fixture_key" > "$work/smtp.conf"
if "$work/clamav-email" detection 2>"$work/log"; then
  echo 'Expected invalid configuration to fail' >&2
  exit 1
fi
grep -q 'invalid SMTP configuration' "$work/log"
[[ ! -e "$work/message" ]]

grep -Fxq 'VirusEvent /etc/clamav/clamav-email detection' "$clamav/clamd.conf.tmpl"
grep -Fxq 'OnErrorExecute /etc/clamav/clamav-email freshclam-error' "$clamav/freshclam.conf"
grep -Fxq 'exec /etc/clamav/clamav-email quarantine' \
  "$repo/home/dot_config/system/usr/local/bin/executable_clamav-notification"
echo 'ClamAV alert checks passed'

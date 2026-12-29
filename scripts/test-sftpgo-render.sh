#!/usr/bin/env bash
# Exercise the real renderer without using any local credentials or Chezmoi data.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
template="$root/home/dot_config/system/usr/local/etc/sftpgo/private_sftpgo.json.tmpl"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
mkdir -p "$fixture"/{home,source}
for qubes in false true; do
  cat > "$fixture/config.yaml" <<YAML
data:
  host:
    qubes: $qubes
    hostname: sample
    domain: example.test
    smtp: {host: smtp.example.test, port: 587, from: 'Example "SMTP"', user: sample}
  user:
    cloudflare: {username: sample@example.test}
YAML
  domain=sftp.sample.example.test
  if [[ "$qubes" == true ]]; then domain=sftp.sample-qube.example.test; fi
  value=$'example"with\nnewlines\\backslashes'
  env -i PATH="$PATH" HOME="$fixture/home" JUMPCLOUD_BINDDN_USER=sample \
    JUMPCLOUD_ORG_ID=example JUMPCLOUD_BINDDN_PASSWORD="$value" SENDGRID_API_KEY="$value" \
    chezmoi --config="$fixture/config.yaml" --source="$fixture/source" --destination="$fixture/home" \
    execute-template < "$template" |
    jq -e --arg domain "$domain" --arg value "$value" '
      (.kms.secrets | type) == "object" and .acme.domains[0] == $domain and
      .smtp.from == "Example \"SMTP\"" and .smtp.password == $value and
      (.plugins[0].args | index("--ldap-password=" + $value)) != null' > /dev/null
done
printf 'SFTPGo templates passed\n'

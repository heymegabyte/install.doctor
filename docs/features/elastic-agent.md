---
title: Check an Elastic Agent installation
description: Locate the Elastic Agent executable and check optional Fleet settings without starting the agent or contacting a server.
sidebar_label: Elastic Agent
slug: /integrations/elastic-agent
---

Run this check from the repository root on macOS or Linux with Node.js 24.2 or later.

```sh
node scripts/check-elastic-agent.mjs
```

The check looks for an executable named `elastic-agent` in absolute directories on `PATH`, then in `/Library/Elastic/Agent`, `/opt/Elastic/Agent` and `/usr/share/elastic-agent`. It never runs that executable.

A machine with the agent installed and no Fleet settings might report

```json
{"executableFound":true,"fleetServer":"unset","caFingerprint":"unset"}
```

## Check Fleet settings

To check a proposed server address, set `ELASTIC_FLEET_SERVER` for this command only.

```sh
ELASTIC_FLEET_SERVER=https://fleet.example:8220 node scripts/check-elastic-agent.mjs
```

| Field | Meaning |
| --- | --- |
| `executableFound` | A file in the search paths is executable by the current user. If false, check the installation directory and permissions. |
| `fleetServer` | The optional `ELASTIC_FLEET_SERVER` must be an HTTPS origin without credentials, a custom path, a query or a fragment. |
| `caFingerprint` | The optional `ELASTIC_FLEET_CA_FINGERPRINT` must contain exactly 64 hexadecimal characters. |

Each optional setting is reported as `valid`, `invalid` or `unset`. An invalid setting produces exit code 1. A missing executable or unset values alone produce exit code 0. The check reports only these results and leaves the input values private.

## Confirm enrollment separately

The check runs on demand. It does not read enrollment tokens, install services, contact Fleet or forward logs. A valid format cannot confirm certificate trust or connectivity. Use your organization's Fleet console to confirm the agent's enrollment, health and assigned policy before relying on its logs.

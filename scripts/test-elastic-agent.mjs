import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { hasElasticAgent, inspectFleetOptions } from "./check-elastic-agent.mjs";

test("discovery checks executable files without running them", t => {
  const directory = mkdtempSync(join(tmpdir(), "elastic-agent-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const executable = join(directory, "elastic-agent");
  const marker = join(directory, "executed");
  const search = ["", ".", join(directory, "missing"), directory].join(delimiter);
  assert.equal(hasElasticAgent(search), false);
  mkdirSync(executable);
  assert.equal(hasElasticAgent(search), false);
  rmSync(executable, { recursive: true });
  writeFileSync(executable, '#!/bin/sh\ntouch "' + marker + '"\n', { mode: 0o600 });
  assert.equal(hasElasticAgent(search), false);
  chmodSync(executable, 0o700);
  assert.equal(hasElasticAgent(search), true);
  assert.equal(hasElasticAgent("", [directory]), true);
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./check-elastic-agent.mjs", import.meta.url))], {
    env: { PATH: directory, ELASTIC_FLEET_SERVER: "https://user@fleet.example", ELASTIC_FLEET_CA_FINGERPRINT: "invalid-value" },
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout), { executableFound: true, fleetServer: "invalid", caFingerprint: "invalid" });
  assert.equal(existsSync(marker), false);
});

test("Fleet input checks report format only and never resolve a destination", () => {
  assert.deepEqual(inspectFleetOptions(), { fleetServer: "unset", caFingerprint: "unset" });
  assert.deepEqual(inspectFleetOptions("https://fleet.example:8220/", "bA".repeat(32)), {
    fleetServer: "valid", caFingerprint: "valid",
  });
  for (const server of [
    "http://fleet.example", "https://fleet.example:99999", "https://fleet.example:0",
    "https://fleet.example/other", "https://fleet.example?x", "https://fleet.example#x",
    "https://user@fleet.example", "https://", "https://fleet.example/../",
  ]) {
    assert.equal(inspectFleetOptions(server).fleetServer, "invalid");
  }
  assert.equal(inspectFleetOptions("", "b".repeat(63)).caFingerprint, "invalid");
  assert.equal(inspectFleetOptions("", "z".repeat(64)).caFingerprint, "invalid");
});

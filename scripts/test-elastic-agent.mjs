import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { hasElasticAgent } from "./check-elastic-agent.mjs";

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
  assert.equal(existsSync(marker), false);
});

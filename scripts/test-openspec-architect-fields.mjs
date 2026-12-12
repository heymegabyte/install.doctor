import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("./validate-openspec-architect.ts", import.meta.url));
const fixture = mkdtempSync(join(tmpdir(), "openspec-architect-fields-"));
try {
  const dir = join(fixture, "openspec", "changes", "sample");
  const scripts = join(fixture, "scripts");
  mkdirSync(dir, { recursive: true });
  mkdirSync(scripts);
  const gate = join(scripts, "validate-openspec-architect.ts");
  copyFileSync(source, gate);
  const git = (...args) => assert.equal(spawnSync("git", args, { cwd: fixture }).status, 0);
  git("init", "-q");

  const check = (content, accepted) => {
    writeFileSync(join(dir, "proposal.md"), "# Sample\n\n" + content + "\n");
    git("add", "openspec");
    const result = spawnSync(process.execPath, ["--experimental-strip-types", gate, "--json"],
      { cwd: fixture, encoding: "utf8" });
    assert.equal(result.status, accepted ? 0 : 1, result.stderr);
    const { findings } = JSON.parse(result.stdout);
    assert.equal(findings.length, accepted ? 0 : 1);
  };
  check("**Architect:** codex\n**Architect Role:** assigned", true);
  check("> **Architect:** Claude\n> **Architect Role:** assigned", true);
  check("- **Architect:** antigravity\n- **Architect Role:** assigned", true);
  check("**Architect:** opencode\n**Architect Role:** assigned", false);
  check("**Architect Role:** assigned", false);
  check("**Architect:**\ncodex\n**Architect Role:** assigned", false);
  check("**Architect:** codex\n**Architect Role:** pending", false);
  check("**Architect:** codex\n**Architect Role:** assigned\n- **Architect:** opencode", false);
  check("**Architect:** codex\n**Architect Role:** assigned\n> **Architect Role:** pending", false);
  check("~~~markdown\n**Architect:** codex\n**Architect Role:** assigned\n~~~", false);
  check("~~~markdown\n**Architect:** opencode\n~~~\n**Architect:** Codex\n**Architect Role:** assigned", true);
  console.log("11 architect field fixtures passed");
} finally {
  rmSync(fixture, { recursive: true, force: true });
}

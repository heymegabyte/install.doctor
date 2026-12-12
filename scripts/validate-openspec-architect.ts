#!/usr/bin/env -S node --experimental-strip-types
/**
 * Reject active OpenSpec architecture changes lacking an assigned Frontier Architect.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHANGES_DIR = join(ROOT, "openspec", "changes");
const ALLOWED_ARCHITECTS = new Set(["claude", "codex", "antigravity"]);
// Repository guidance specifies the semantic fields, not a blockquote presentation. Accept both the canonical
// plain form and the older blockquoted form while keeping the identity and role values exact.
const ARCHITECT_PATTERN = /^(?:> )?\*\*Architect:\*\*\s+([a-z0-9_-]+)\s*$/m;
const ROLE_PATTERN = /^(?:> )?\*\*Architect Role:\*\*\s+assigned\s*$/m;
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--json")) {
  process.stderr.write("Usage: validate-openspec-architect.ts [--json]\n");
  process.exit(2);
}
const json = args[0] === "--json";

const inventory = spawnSync("git", [
  "ls-files", "-z", "openspec/changes/*/proposal.md",
  "openspec/changes/*/design.md", "openspec/changes/*/tasks.md",
], { cwd: ROOT, encoding: "utf8" });
if (inventory.error || inventory.status !== 0) {
  process.stderr.write("OpenSpec architect validation could not read the Git inventory.\n");
  process.exit(1);
}
const trackedArtifacts = new Set(inventory.stdout.split("\0").filter(Boolean));

function validateOpenSpecArchitects(): number {
  if (!existsSync(CHANGES_DIR)) {
    return 0;
  }
  const errors: string[] = [];
  const findings: Array<{
    change: string;
    errors: string[];
    checklist: { completed: number; remaining: number } | null;
  }> = [];
  const entries = readdirSync(CHANGES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "archive")
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    const changeDir = join(CHANGES_DIR, entry.name);
    const changeErrors: string[] = [];
    for (const fileName of ["proposal.md", "design.md"]) {
      const artifactPath = join(changeDir, fileName);
      const rel = relative(ROOT, artifactPath);
      if (!existsSync(artifactPath) || !trackedArtifacts.has(rel)) {
        continue;
      }
      const content = readFileSync(artifactPath, "utf8");
      const match = ARCHITECT_PATTERN.exec(content);
      if (!match || !ALLOWED_ARCHITECTS.has(match[1] ?? "")) {
        changeErrors.push(`${rel}: missing or invalid frontier Architect`);
      }
      if (!ROLE_PATTERN.test(content)) {
        changeErrors.push(`${rel}: Architect Role must be assigned`);
      }
    }
    if (changeErrors.length === 0) continue;
    errors.push(...changeErrors);
    const tasks = join(changeDir, "tasks.md");
    let checklist = null;
    if (trackedArtifacts.has(relative(ROOT, tasks)) && existsSync(tasks)) {
      const content = readFileSync(tasks, "utf8");
      const statuses = [...content.matchAll(/^\s*[-*+]\s+\[([ xX~-])\]\s/gm)];
      if (statuses.length > 0) {
        const completed = statuses.filter(match => match[1].toLowerCase() === "x").length;
        checklist = { completed, remaining: statuses.length - completed };
      }
    }
    findings.push({ change: entry.name, errors: changeErrors, checklist });
  }

  if (json) process.stdout.write(JSON.stringify({ findings }, null, 2) + "\n");
  if (errors.length > 0) {
    if (!json) process.stderr.write(`${errors.join("\n")}\n`);
    return 1;
  }
  return 0;
}

process.exit(validateOpenSpecArchitects());

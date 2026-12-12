#!/usr/bin/env node
/**
 * Disposable Cargo 1.84.0 sparse-index compatibility fixture (task 1.2a).
 *
 * Starts a loopback fake upstream and the local proxy (with the cargo-proxy
 * origin redirected to the fake), then drives a real Cargo 1.84.0 client at a
 * temporary project through the proxy to prove:
 *   - a valid sparse index entry is accepted and resolves, and
 *   - each authoritative missing status (404/410/451) surfaces as "crate not
 *     found" rather than a corrupt/poisoned representation.
 *
 * No external network is used: the proxy's Nexus and cargo-proxy origins both
 * point at the loopback fake. This is a disposable fixture, not part of the
 * routine test-all.sh suite.
 */

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(CURRENT_DIR);
const LOCAL_PROXY_PATH = join(REPO_ROOT, "home/dot_local/bin/executable_megabyte-local-proxy.ts");
const NODE_BIN = process.execPath;
const CARGO = "cargo";
const TOOLCHAIN = "1.84.0";

const SERDE_ENTRY =
  '{"name":"serde","vers":"1.0.210","deps":[],"cksum":"c348f600bb10c0a1c4dac0e26fd0e9b3b1e787f02f56b3ff08926ac3f096ba7c","features":{"default":[],"std":[]},"yanked":false,"links":null}\n';

function allocateRandomPort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error("Unable to allocate ephemeral port")));
      }
    });
  });
}

async function waitForHttpReady(url, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (res.status > 0) {
        await res.arrayBuffer();
        return;
      }
    } catch {
      // Retry until ready.
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function versionOutput() {
  const res = spawnSync(CARGO, [`+${TOOLCHAIN}`, "--version"], { encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`Cargo ${TOOLCHAIN} toolchain is not available: ${res.stderr}`);
  }
  return res.stdout.trim();
}

async function runCargo(projectDir, cargoHome, extraEnv = {}) {
  const { execFile } = await import("node:child_process");
  return new Promise((resolve) => {
    execFile(CARGO, [`+${TOOLCHAIN}`, "generate-lockfile", "--verbose"], {
      cwd: projectDir,
      encoding: "utf8",
      env: { ...process.env, CARGO_HOME: cargoHome, ...extraEnv },
      timeout: 20_000,
    }, (error, stdout, stderr) => resolve({
      status: error ? (Number.isInteger(error.code) ? error.code : null) : 0,
      stdout,
      stderr,
    }));
  });
}

function writeCargoProject(dir, dependency) {
  const manifest =
    `[package]\nname = "probe"\nversion = "0.1.0"\nedition = "2021"\n\n` +
    `[dependencies]\n${dependency}\n`;
  writeFileSync(join(dir, "Cargo.toml"), manifest, "utf8");
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "main.rs"), "fn main() {}\n", "utf8");
  mkdirSync(join(dir, ".cargo"), { recursive: true });
}

async function main() {
  const children = [];
  const servers = [];
  const tempDirs = [];

  const cleanup = () => {
    for (const child of children) child.kill("SIGTERM");
    for (const srv of servers) srv.close();
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  };

  try {
    console.log(`cargo: ${versionOutput()}`);

    const fakePort = await allocateRandomPort();
    const routes = new Map();
    const fake = createServer((req, res) => {
      const path = req.url ?? "/";
      const route = routes.get(path);
      if (!route) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("fake: not found\n");
        return;
      }
      res.writeHead(route.status, { "Content-Type": route.contentType ?? "text/plain" });
      res.end(route.body ?? "");
    });
    servers.push(fake);
    await new Promise((resolve) => fake.listen(fakePort, "127.0.0.1", resolve));

    const proxyCacheDir = mkdtempSync(join(tmpdir(), "cargo1840-proxy-"));
    tempDirs.push(proxyCacheDir);
    const cargoHome = mkdtempSync(join(tmpdir(), "cargo1840-home-"));
    tempDirs.push(cargoHome);
    const proxyPort = await allocateRandomPort();
    const proxy = spawn(NODE_BIN, ["--experimental-strip-types", LOCAL_PROXY_PATH], {
      env: {
        ...process.env,
        MEGABYTE_LOCAL_PROXY_PORT: String(proxyPort),
        MEGABYTE_CACHE_ROOT: proxyCacheDir,
        MEGABYTE_NEXUS_URL: `http://127.0.0.1:${fakePort}`,
        MEGABYTE_UPSTREAM_ORIGIN_OVERRIDES: JSON.stringify({
          "cargo-proxy": `http://127.0.0.1:${fakePort}`,
          "cargo-crates-proxy": `http://127.0.0.1:${fakePort}`,
        }),
      },
      stdio: "ignore",
    });
    children.push(proxy);
    await waitForHttpReady(`http://127.0.0.1:${proxyPort}/healthz`);

    // Scenario 1: valid index entry resolves.
    routes.set("/repository/cargo-proxy/se/rd/serde", { status: 404 });
    routes.set("/se/rd/serde", { status: 200, contentType: "application/json", body: SERDE_ENTRY });

    const validDir = mkdtempSync(join(tmpdir(), "cargo1840-valid-"));
    tempDirs.push(validDir);
    writeCargoProject(validDir, 'serde = "1.0"');
    writeFileSync(
      join(validDir, ".cargo", "config.toml"),
      "[source.crates-io]\nreplace-with = \"probe\"\n\n[source.probe]\nregistry = " +
        `\"sparse+http://127.0.0.1:${proxyPort}/repository/cargo-proxy/\"\n`,
      "utf8",
    );
    const valid = await runCargo(validDir, cargoHome);
    console.log(`[valid-index] exit=${valid.status}`);
    console.log(valid.stdout.trimEnd());
    if (valid.stderr) console.log(valid.stderr.trimEnd());
    assert.equal(valid.status, 0, "Cargo should resolve a valid sparse index entry");

    // Scenario 2: each authoritative missing status surfaces as "not found".
    for (const status of [404, 410, 451]) {
      const missingDir = mkdtempSync(join(tmpdir(), `cargo1840-missing-${status}-`));
      tempDirs.push(missingDir);
      writeCargoProject(missingDir, 'does-not-exist = "1.0"');
      writeFileSync(
        join(missingDir, ".cargo", "config.toml"),
        "[source.crates-io]\nreplace-with = \"probe\"\n\n[source.probe]\nregistry = " +
          `\"sparse+http://127.0.0.1:${proxyPort}/repository/cargo-proxy/\"\n`,
        "utf8",
      );
      routes.set(`/repository/cargo-proxy/do/es/does-not-exist`, { status });
      routes.set(`/do/es/does-not-exist`, { status, body: "not found\n" });

      const result = await runCargo(missingDir, cargoHome);
      const combined = `${result.stdout}\n${result.stderr}`;
      console.log(`[missing-${status}] exit=${result.status}`);
      console.log(combined.trimEnd());
      assert.notEqual(result.status, 0, `Cargo should fail to resolve a missing crate (status ${status})`);
      assert.match(
        combined,
        /not found|no matching|failed to select|unable to get/i,
        `Cargo should report the missing crate for status ${status}`,
      );
    }

    console.log("Cargo 1.84.0 fixture: all scenarios passed.");
  } finally {
    cleanup();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

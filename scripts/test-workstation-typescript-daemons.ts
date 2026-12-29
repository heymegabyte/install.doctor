#!/usr/bin/env -S node --experimental-strip-types
/**
 * Integration & Behavioral Test Suite for Canonical Workstation TypeScript Daemons:
 * - megabyte-local-proxy.ts (:4880 runtime contract)
 * - ollama-auth-proxy.ts (:11435 zero-buffering auth gateway contract)
 * - workstation-hw-exporter.ts (:9835 Prometheus telemetry contract)
 * - workstation-doctor.ts (JSON diagnostic schema contract)
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, utimesSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(CURRENT_DIR);
const NODE_BIN = process.execPath;

function extractHeredoc(scriptPath: string, pattern: RegExp, outputName: string): string {
  const source = readFileSync(scriptPath, "utf8");
  const match = source.match(pattern);
  assert.ok(match?.[1], `Unable to extract ${outputName} from ${scriptPath}`);
  const outputPath = join(FIXTURE_DIR, outputName);
  writeFileSync(outputPath, match[1], { mode: 0o755 });
  return outputPath;
}

const FIXTURE_DIR = mkdtempSync(join(tmpdir(), "workstation-daemons-"));
const LOCAL_PROXY_PATH = join(REPO_ROOT, "home/dot_local/bin/executable_megabyte-local-proxy.ts");
const DOCTOR_PATH = join(REPO_ROOT, "home/dot_local/bin/executable_workstation-doctor.ts");
const OLLAMA_PROXY_PATH = join(REPO_ROOT, "home/dot_local/libexec/executable_ollama-admission-proxy.mts");
const HW_EXPORTER_PATH = extractHeredoc(
  join(REPO_ROOT, "home/dot_local/bin/post-installx/executable_post-workstation.sh"),
  /cat > "\$TMP_DIR\/workstation-hw-exporter\.ts" <<'TSEOF'\n([\s\S]*?)\nTSEOF/,
  "workstation-hw-exporter.ts",
);

function allocateRandomPort(): Promise<number> {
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

async function waitForHttpReady(url: string, timeoutMs = 5_000): Promise<void> {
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

describe("Workstation TypeScript Daemons", () => {
  const children: ChildProcess[] = [];
  const tempDirs: string[] = [];
  const servers: Server[] = [];

  after(() => {
    for (const child of children) {
      child.kill("SIGTERM");
    }
    for (const srv of servers) {
      srv.close();
    }
    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    rmSync(FIXTURE_DIR, { recursive: true, force: true });
  });

  it("serves health while the startup cache scan is paused, then evicts the oldest blob", async () => {
    const port = await allocateRandomPort();
    const cacheDir = mkdtempSync(join(tmpdir(), "mb-proxy-prune-"));
    tempDirs.push(cacheDir);
    const shard = join(cacheDir, "local-proxy", "blobs", "aa");
    const metadataShard = join(cacheDir, "local-proxy", "meta", "aa");
    const marker = join(cacheDir, "resume");
    mkdirSync(shard, { recursive: true });
    mkdirSync(metadataShard, { recursive: true });
    const digest = "a".repeat(64);
    const older = join(shard, digest + ".bin");
    const olderHeader = join(shard, digest + ".hdr.json");
    const newer = join(shard, "aa" + "b".repeat(62) + ".bin");
    const temporary = join(metadataShard, ".tmp-pending");
    writeFileSync(older, Buffer.alloc(64));
    writeFileSync(olderHeader, "{}");
    writeFileSync(newer, Buffer.alloc(64));
    writeFileSync(temporary, "pending");
    utimesSync(older, 1, 1);
    const pauseScan = [
      'import fs, { access } from "node:fs/promises";',
      'import { syncBuiltinESMExports } from "node:module";',
      'import { setTimeout as delay } from "node:timers/promises";',
      'const readdir = fs.readdir;',
      'fs.readdir = async (path, ...args) => {',
      '  if (String(path).endsWith("/blobs")) {',
      '    while (!await access(process.env.PRUNE_TEST_MARKER).then(() => true, () => false)) await delay(20);',
      '  }',
      '  return readdir(path, ...args);',
      '};',
      'syncBuiltinESMExports();',
    ].join("\n");
    children.push(spawn(NODE_BIN, [
      "--experimental-strip-types", "--import", "data:text/javascript," + encodeURIComponent(pauseScan), LOCAL_PROXY_PATH,
    ], {
      env: {
        ...process.env, MEGABYTE_LOCAL_PROXY_PORT: String(port), MEGABYTE_CACHE_ROOT: cacheDir,
        MEGABYTE_LOCAL_PROXY_MAX_BYTES: "96", PRUNE_TEST_MARKER: marker,
      },
      stdio: "ignore",
    }));
    const base = `http://127.0.0.1:${port}`;
    await waitForHttpReady(base + "/healthz");
    assert.equal(existsSync(older), true);
    writeFileSync(marker, "");
    const deadline = Date.now() + 5_000;
    while (existsSync(olderHeader) && Date.now() < deadline) await delay(20);
    assert.equal(existsSync(older), false);
    assert.equal(existsSync(olderHeader), false);
    assert.equal(existsSync(newer), true);
    assert.equal(existsSync(temporary), true);
    const metrics = await fetch(base + "/metrics").then((response) => response.text());
    assert.match(metrics, /^megabyte_local_proxy_evictions_total 1$/m);
  });

  it("megabyte-local-proxy.ts serves /healthz, /stats, /metrics, and cargo-proxy config.json", async () => {
    const port = await allocateRandomPort();
    const cacheDir = mkdtempSync(join(tmpdir(), "mb-proxy-test-"));
    tempDirs.push(cacheDir);

    const proc = spawn(NODE_BIN, ["--experimental-strip-types", LOCAL_PROXY_PATH], {
      env: {
        ...process.env,
        MEGABYTE_LOCAL_PROXY_PORT: String(port),
        MEGABYTE_CACHE_ROOT: cacheDir,
      },
      stdio: "ignore",
    });
    children.push(proc);

    const base = `http://127.0.0.1:${port}`;
    await waitForHttpReady(`${base}/healthz`);

    const healthRes = await fetch(`${base}/healthz`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.status, "ok");
    assert.equal(healthJson.runtime, "node-typescript");

    const cargoRes = await fetch(`${base}/repository/cargo-proxy/config.json`);
    assert.equal(cargoRes.status, 200);
    assert.equal(cargoRes.headers.get("x-megabyte-cache"), "HIT-LOCAL-CARGO-CONFIG");
    const cargoJson = (await cargoRes.json()) as { dl: string; api: string };
    assert.ok(cargoJson.dl.startsWith(`${base}/repository/cargo-crates-proxy/`));

    const statsRes = await fetch(`${base}/stats`);
    assert.equal(statsRes.status, 200);
    const statsJson = (await statsRes.json()) as { total_hits: number };
    assert.equal(statsJson.total_hits, 1);

    const metricsRes = await fetch(`${base}/metrics`);
    assert.equal(metricsRes.status, 200);
    const metricsText = await metricsRes.text();
    assert.match(metricsText, /megabyte_local_proxy_requests_total\{result="HIT-LOCAL-CARGO-CONFIG"\} 1/);
  });

  it("serves a previously cached artifact from disk after Nexus goes offline and the proxy restarts", async () => {
    const upstreamPort = await allocateRandomPort();
    const proxyPort = await allocateRandomPort();
    const cacheDir = mkdtempSync(join(tmpdir(), "mb-nexus-outage-"));
    tempDirs.push(cacheDir);
    const artifact = Buffer.from("locked artifact fixture");
    const nexus = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(artifact);
    });
    servers.push(nexus);
    await new Promise<void>((resolve) => nexus.listen(upstreamPort, "127.0.0.1", resolve));

    const base = `http://127.0.0.1:${proxyPort}`;
    const artifactUrl = `${base}/repository/npm-group/@theme.tools/sdk/-/sdk-1.0.0.tgz`;
    async function startProxy(): Promise<ChildProcess> {
      const child = spawn(NODE_BIN, ["--experimental-strip-types", LOCAL_PROXY_PATH], {
        env: {
          ...process.env,
          MEGABYTE_LOCAL_PROXY_PORT: String(proxyPort),
          MEGABYTE_CACHE_ROOT: cacheDir,
          MEGABYTE_NEXUS_URL: `http://127.0.0.1:${upstreamPort}`,
        },
        stdio: "ignore",
      });
      children.push(child);
      await waitForHttpReady(`${base}/healthz`);
      return child;
    }

    const firstProxy = await startProxy();
    const warm = await fetch(artifactUrl);
    assert.equal(warm.headers.get("x-megabyte-cache"), "MISS-VIA-NEXUS");
    assert.deepEqual(Buffer.from(await warm.arrayBuffer()), artifact);
    await new Promise<void>((resolve) => nexus.close(() => resolve()));
    await new Promise<void>((resolve) => {
      firstProxy.once("exit", () => resolve());
      firstProxy.kill("SIGTERM");
    });

    await startProxy();
    const cached = await fetch(artifactUrl);
    assert.equal(cached.status, 200);
    assert.equal(cached.headers.get("x-megabyte-cache"), "HIT-LOCAL");
    assert.deepEqual(Buffer.from(await cached.arrayBuffer()), artifact);
    const cold = await fetch(artifactUrl.replaceAll("1.0.0", "1.0.1"));
    assert.equal(cold.status, 502);
    await cold.arrayBuffer();
  });

  it("rejects non-loopback listeners and unsafe Nexus origins before startup", () => {
    const cases = [
      { MEGABYTE_LOCAL_PROXY_HOST: "0.0.0.0" },
      { MEGABYTE_NEXUS_URL: "http://example.invalid" },
      { MEGABYTE_NEXUS_URL: "https://fixture-user:fixture-password@example.invalid" },
      { MEGABYTE_NEXUS_URL: "https://example.invalid/repository" },
    ];
    for (const configuration of cases) {
      const result = spawnSync(NODE_BIN, ["--experimental-strip-types", LOCAL_PROXY_PATH], {
        env: { ...process.env, MEGABYTE_LOCAL_PROXY_HOST: "127.0.0.1", MEGABYTE_NEXUS_URL: "https://nexus.megabyte.space", ...configuration },
        encoding: "utf8",
        timeout: 5_000,
      });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /literal loopback address|credential-free HTTPS origin/);
      assert.doesNotMatch(result.stderr, /fixture-password/);
    }
  });

  it("isolates public group and APT Nexus machine credentials", async () => {
    const port = await allocateRandomPort();
    const cacheDir = mkdtempSync(join(tmpdir(), "mb-public-nexus-"));
    tempDirs.push(cacheDir);
    writeFileSync(join(cacheDir, "nexus-public-access-client-id"), "fixture-public-id");
    writeFileSync(join(cacheDir, "nexus-public-access-client-secret"), "fixture-public-secret");
    writeFileSync(join(cacheDir, "nexus-access-client-id"), "fixture-apt-id");
    writeFileSync(join(cacheDir, "nexus-access-client-secret"), "fixture-apt-secret");
    const mockFetch = `
      const original = globalThis.fetch;
      globalThis.fetch = (target, opts) => {
        const url = new URL(target);
        if (url.hostname === "nexus.megabyte.space") {
          const approved = /^\\/repository\\/(npm-group|pypi-group)\\//.test(url.pathname);
          const credential = opts.headers["CF-Access-Client-Id"] === "fixture-public-id"
            && opts.headers["CF-Access-Client-Secret"] === "fixture-public-secret";
          const apt = url.pathname.startsWith("/repository/apt-ubuntu-proxy/dists/") && !url.search;
          const aptCredential = opts.headers["CF-Access-Client-Id"] === "fixture-apt-id"
            && opts.headers["CF-Access-Client-Secret"] === "fixture-apt-secret";
          if (approved !== credential || apt !== aptCredential || ((approved || apt) && opts.redirect !== "error")) {
            return Promise.resolve(new Response("bad credential routing", { status: 500 }));
          }
          if (url.pathname.endsWith("/fallback-fixture")) return Promise.reject(new Error("Nexus redirect refused"));
          return Promise.resolve(new Response("nexus fixture", { status: 200 }));
        }
        if (url.hostname === "registry.npmjs.org" && url.pathname === "/fallback-fixture") {
          const exposed = Object.keys(opts.headers).some((name) => name.toLowerCase().startsWith("cf-access-"));
          return Promise.resolve(new Response(exposed ? "leaked" : "public fixture", { status: exposed ? 500 : 200 }));
        }
        return original(target, opts);
      };
    `;
    const proc = spawn(NODE_BIN, ["--experimental-strip-types", "--import",
      "data:text/javascript," + encodeURIComponent(mockFetch), LOCAL_PROXY_PATH], {
      env: { ...process.env, MEGABYTE_LOCAL_PROXY_PORT: String(port),
        MEGABYTE_CACHE_ROOT: cacheDir, MEGABYTE_NEXUS_URL: "https://nexus.megabyte.space",
        CREDENTIALS_DIRECTORY: cacheDir },
      stdio: "ignore",
    });
    children.push(proc);
    const base = `http://127.0.0.1:${port}`;
    await waitForHttpReady(base + "/healthz");
    for (const group of ["npm-group", "pypi-group", "apt-ubuntu", "apt-ubuntu-proxy/dists", "apt-ubuntu-proxy/admin"]) {
      const result = await fetch(`${base}/repository/${group}/package-fixture`);
      assert.equal(result.status, 200);
      assert.equal(await result.text(), "nexus fixture");
    }
    const query = await fetch(base + "/repository/apt-ubuntu-proxy/dists/package-fixture?extra=1");
    assert.equal(query.status, 200);
    assert.equal(await query.text(), "nexus fixture");
    const fallback = await fetch(base + "/repository/npm-group/fallback-fixture");
    assert.equal(fallback.status, 200);
    assert.equal(await fallback.text(), "public fixture");
  });

  it("routes exact private npm names before shared cache and rejects public fallback", async () => {
    const [port, originPort] = await Promise.all([allocateRandomPort(), allocateRandomPort()]);
    const cacheDir = mkdtempSync(join(tmpdir(), "mb-private-npm-"));
    tempDirs.push(cacheDir);
    const origin = `http://127.0.0.1:${originPort}`;
    const base = `http://127.0.0.1:${port}`;
    const nexus = "https://nexus.megabyte.space";
    const secret = join(cacheDir, "nexus-npm-access-client-secret");
    writeFileSync(join(cacheDir, "nexus-npm-access-client-id"), "fixture-edge-id");
    writeFileSync(secret, "fixture-edge-secret");
    let status = 403;
    let publicHits = 0;
    let hostedHits = 0;
    let hostedHeadHits = 0;
    let finishArchive: (() => void) | undefined;
    let wrongRange = false;
    let nexusScopeAvailable = false;
    let nexusScopeHits = 0;
    const upstream = createServer((req, res) => {
      if (req.url?.startsWith("/public/")) {
        assert.equal(req.headers["cf-access-client-id"], undefined);
        assert.equal(req.headers["cf-access-client-secret"], undefined);
        publicHits++;
        res.writeHead(200).end("public fallback");
        return;
      }
      if (req.url === "/repository/npm-group/public-fixture") {
        assert.equal(req.headers["cf-access-client-id"], undefined);
        res.writeHead(200, { "Content-Type": "text/html; charset=UTF-8" }).end("<html>Access login</html>");
        return;
      }
      if (decodeURIComponent(req.url ?? "").startsWith("/repository/npm-group/@theme-tools/")) {
        nexusScopeHits++;
        res.writeHead(nexusScopeAvailable ? 200 : 503, { "Content-Type": "application/json" });
        res.end(nexusScopeAvailable ? '{"name":"@theme-tools/fixture"}' : '{"error":"fixture outage"}');
        return;
      }
      hostedHits++;
      assert.match(req.url ?? "", /^\/repository\/npm-hosted\//);
      assert.equal(req.headers.authorization, "Bearer fixture-token");
      assert.equal(req.headers["cf-access-client-id"], "fixture-edge-id");
      assert.equal(req.headers["cf-access-client-secret"], "fixture-edge-secret");
      if (req.method === "HEAD") {
        hostedHeadHits++;
        assert.equal(req.url, "/repository/npm-hosted/reserved-fixture/-/fixture.tgz");
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": "42" }).end();
        return;
      }
      if (req.url === "/repository/npm-hosted/reserved-fixture/-/fixture.tgz") {
        assert.equal(req.headers["accept-encoding"], "identity");
        if (req.headers.range) {
          assert.equal(req.headers.range, "bytes=2-4");
          assert.equal(req.headers["if-range"], '"fixture-v1"');
          res.writeHead(206, { "Content-Type": "application/octet-stream", "Content-Range": wrongRange ? "bytes 1-3/6" : "bytes 2-4/6", "Content-Length": "3" }).end("cde");
          return;
        }
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": "6" });
        res.write("abc");
        finishArchive = () => res.end("def");
        return;
      }
      if (status === 204) {
        res.writeHead(200, { "Content-Type": "text/html" }).end("<html>Access login</html>");
        return;
      }
      if (status === 302) {
        res.writeHead(status, { Location: origin + "/public/redirect" }).end();
        return;
      }
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        versions: { "1.0.0": { dist: { tarball: nexus + "/repository/npm-hosted/reserved-fixture/-/fixture.tgz" } } },
      }));
    });
    servers.push(upstream);
    await new Promise<void>((resolve) => upstream.listen(originPort, "127.0.0.1", resolve));
    const digest = createHash("sha256").update("npm-group/reserved-fixture|accept=application/json").digest("hex");
    const shard = join(cacheDir, "local-proxy", "meta", digest.slice(0, 2));
    mkdirSync(shard, { recursive: true });
    writeFileSync(join(shard, digest + ".body.json"), "shared cache sentinel");
    writeFileSync(join(shard, digest + ".hdr.json"), JSON.stringify({ ts: Date.now() / 1000, source: "MISS-VIA-UPSTREAM" }));
    const redirectPublic = `
      const fetchOriginal = globalThis.fetch;
      globalThis.fetch = (target, options) => {
        const url = new URL(target);
        return fetchOriginal(url.hostname === "registry.npmjs.org" ? ${JSON.stringify(origin)} + "/public" + url.pathname
          : url.origin === ${JSON.stringify(nexus)} ? ${JSON.stringify(origin)} + url.pathname : target, options);
      };
    `;
    const proc = spawn(NODE_BIN, ["--experimental-strip-types", "--import", "data:text/javascript," + encodeURIComponent(redirectPublic), LOCAL_PROXY_PATH], {
      env: { ...process.env, MEGABYTE_LOCAL_PROXY_PORT: String(port), MEGABYTE_CACHE_ROOT: cacheDir, MEGABYTE_NEXUS_URL: nexus, CREDENTIALS_DIRECTORY: cacheDir, MEGABYTE_NPM_PRIVATE_NAMES: "reserved-fixture", MEGABYTE_NPM_RESERVED_NAMES: "legacy-fixture", MEGABYTE_NPM_NEXUS_ONLY_SCOPES: "@theme-tools" },
      stdio: "ignore",
    });
    children.push(proc);
    await waitForHttpReady(base + "/healthz");
    const path = base + "/repository/npm-group/reserved-fixture";
    const headers = { accept: "application/json", authorization: "Bearer fixture-token" };
    assert.equal((await fetch(path)).status, 401);
    assert.equal((await fetch(base + "/repository/npm-group/%6cegacy-fixture/-/fixture.tgz")).status, 401);
    assert.equal(hostedHits, 0);
    for (const expected of [403, 404, 503]) {
      status = expected;
      assert.equal((await fetch(path, { headers })).status, expected);
    }
    status = 302;
    assert.equal((await fetch(path, { headers })).status, 502);
    status = 200;
    const encoded = await fetch(base + "/repository/npm-group/%72eserved-fixture", { headers });
    assert.equal(encoded.status, 200);
    assert.match(await encoded.text(), /\/repository\/npm-hosted\/reserved-fixture\/-\/fixture.tgz/);
    assert.equal(hostedHits, 5);
    assert.equal(publicHits, 0);
    assert.equal(await (await fetch(base + "/repository/npm-group/public-fixture")).text(), "public fallback");
    assert.equal(publicHits, 1);
    status = 204;
    assert.equal((await fetch(path, { headers })).status, 502);
    assert.equal(publicHits, 1);
    const head = await fetch(base + "/repository/npm-hosted/reserved-fixture/-/fixture.tgz", { method: "HEAD", headers });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-length"), "42");
    assert.equal(head.headers.get("cache-control"), "no-store");
    assert.equal(await head.text(), "");
    assert.equal(hostedHeadHits, 1);
    assert.equal(publicHits, 1);
    const archiveUrl = base + "/repository/npm-hosted/reserved-fixture/-/fixture.tgz";
    const archive = await fetch(archiveUrl, { headers, signal: AbortSignal.timeout(3000) });
    assert.equal(archive.status, 200);
    assert.equal(archive.headers.get("cache-control"), "no-store");
    const reader = archive.body?.getReader();
    assert.ok(reader);
    const first = await reader.read();
    assert.equal(new TextDecoder().decode(first.value), "abc");
    assert.ok(finishArchive);
    finishArchive();
    assert.equal(new TextDecoder().decode((await reader.read()).value), "def");
    assert.equal((await reader.read()).done, true);

    const partial = await fetch(archiveUrl, { headers: { ...headers, range: "bytes=2-4", "if-range": '"fixture-v1"' } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), "bytes 2-4/6");
    assert.equal(await partial.text(), "cde");
    wrongRange = true;
    const mismatch = await fetch(archiveUrl, { headers: { ...headers, range: "bytes=2-4", "if-range": '"fixture-v1"' } });
    assert.equal(mismatch.status, 502);

    const invalidRange = await fetch(archiveUrl, { headers: { ...headers, range: "bytes=0-1,3-4" } });
    assert.equal(invalidRange.status, 400);
    assert.equal(publicHits, 1);

    rmSync(secret);
    assert.equal((await fetch(path, { headers })).status, 502);
    assert.equal(hostedHits, 10);
    assert.equal(readFileSync(join(shard, digest + ".body.json"), "utf8"), "shared cache sentinel");

    const scopedPath = base + "/repository/npm-group/@theme-tools/fixture";
    const scopedHeaders = { accept: "application/json" };
    const oldScopeDigest = createHash("sha256").update("npm-group/@theme-tools/fixture|accept=application/json").digest("hex");
    const scopeShard = join(cacheDir, "local-proxy", "meta", oldScopeDigest.slice(0, 2));
    mkdirSync(scopeShard, { recursive: true });
    writeFileSync(join(scopeShard, oldScopeDigest + ".body.json"), "public cache sentinel");
    writeFileSync(join(scopeShard, oldScopeDigest + ".hdr.json"), JSON.stringify({ ts: Date.now() / 1000, source: "MISS-VIA-UPSTREAM" }));
    assert.equal((await fetch(scopedPath, { headers: scopedHeaders })).status, 503);
    assert.equal((await fetch(base + "/repository/npm-group/%40theme-tools%2Ffixture", { headers: scopedHeaders })).status, 503);
    assert.equal(publicHits, 1);
    nexusScopeAvailable = true;
    const fromNexus = await fetch(scopedPath, { headers: scopedHeaders });
    assert.equal(fromNexus.headers.get("x-megabyte-cache"), "MISS-VIA-NEXUS");
    assert.equal((await fromNexus.json()).name, "@theme-tools/fixture");
    const warmScope = await fetch(scopedPath, { headers: scopedHeaders });
    assert.equal(warmScope.headers.get("x-megabyte-cache"), "HIT-LOCAL-META");
    assert.equal(nexusScopeHits, 3);
    assert.equal(publicHits, 1);

  });

  it("ollama-auth-proxy.ts enforces constant-time Bearer token auth and streams upstream responses", async () => {
    const upstreamPort = await allocateRandomPort();
    const proxyPort = await allocateRandomPort();
    const tempDir = mkdtempSync(join(tmpdir(), "ollama-proxy-test-"));
    tempDirs.push(tempDir);
    const tokenFile = join(tempDir, "ollama-gateway.token");
    writeFileSync(tokenFile, "super-secret-gateway-token-999\n", { mode: 0o600 });

    const upstream = createServer((req, res) => {
      if (req.url === "/api/version") {
        const body = JSON.stringify({ version: "0.40.13-mock", authStripped: !req.headers.authorization });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(body);
        return;
      }
      res.writeHead(404).end();
    });
    servers.push(upstream);
    await new Promise<void>((resolve) => upstream.listen(upstreamPort, "127.0.0.1", resolve));

    const proc = spawn(NODE_BIN, ["--experimental-strip-types", OLLAMA_PROXY_PATH], {
      env: {
        ...process.env,
        OLLAMA_PROXY_PORT: String(proxyPort),
        OLLAMA_UPSTREAM_PORT: String(upstreamPort),
        OLLAMA_GATEWAY_TOKEN_FILE: tokenFile,
      },
      stdio: "ignore",
    });
    children.push(proc);

    const base = `http://127.0.0.1:${proxyPort}`;
    await waitForHttpReady(`${base}/healthz`);

    const unauthRes = await fetch(`${base}/api/version`);
    assert.equal(unauthRes.status, 401);

    const wrongTokenRes = await fetch(`${base}/api/version`, {
      headers: { Authorization: "Bearer wrong-token" },
    });
    assert.equal(wrongTokenRes.status, 401);

    const validRes = await fetch(`${base}/api/version`, {
      headers: { Authorization: "Bearer super-secret-gateway-token-999" },
    });
    assert.equal(validRes.status, 200);
    const validJson = (await validRes.json()) as { version: string; authStripped: boolean };
    assert.equal(validJson.version, "0.40.13-mock");
    assert.equal(validJson.authStripped, true);
  });

  it("workstation-hw-exporter.ts serves valid Prometheus metrics and /healthz", async () => {
    const exporterPort = await allocateRandomPort();
    const proc = spawn(NODE_BIN, ["--experimental-strip-types", HW_EXPORTER_PATH], {
      env: {
        ...process.env,
        HW_EXPORTER_PORT: String(exporterPort),
      },
      stdio: "ignore",
    });
    children.push(proc);

    const base = `http://127.0.0.1:${exporterPort}`;
    await waitForHttpReady(`${base}/healthz`);

    const metricsRes = await fetch(`${base}/metrics`);
    assert.equal(metricsRes.status, 200);
    const body = await metricsRes.text();
    assert.match(body, /# HELP nvidia_gpu_temperature_celsius/);
    assert.match(body, /# HELP nvme_smart_critical_warning/);
  });

  it("workstation-doctor.ts --json emits a structured WorkstationDoctorReport", () => {
    const res = spawnSync(
      NODE_BIN,
      ["--experimental-strip-types", DOCTOR_PATH, "--json"],
      { encoding: "utf8", timeout: 15_000 },
    );
    const parsed = JSON.parse(res.stdout) as {
      host: string;
      platform: string;
      findings: unknown[];
      passedCount: number;
    };
    assert.equal(typeof parsed.host, "string");
    assert.ok(Array.isArray(parsed.findings));
    assert.ok(parsed.findings.length >= 6);
  });
});

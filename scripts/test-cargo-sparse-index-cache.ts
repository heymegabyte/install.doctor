#!/usr/bin/env -S node --experimental-strip-types
/**
 * Disposable regression suite for the Cargo sparse-index cache validation unit.
 *
 * Every upstream candidate (Nexus pass-through and the `cargo-proxy` origin) is
 * redirected to a local loopback fake server via MEGABYTE_NEXUS_URL and
 * MEGABYTE_UPSTREAM_ORIGIN_OVERRIDES, so the fixture never touches the real
 * network. Each test uses its own ephemeral proxy process and temporary cache
 * root; production defaults remain unchanged because those are only set here.
 */

import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(CURRENT_DIR);
const NODE_BIN = process.execPath;
const LOCAL_PROXY_PATH = join(REPO_ROOT, "home/dot_local/bin/executable_megabyte-local-proxy.ts");

const SERDE_VALID_BODY =
  '{"name":"serde","vers":"1.0.210","cksum":"0a1a","features":{},"yanked":false}\n' +
  '{"name":"serde","vers":"1.0.209","deps":[],"links":null}\n';
const SERDE_HTML_BODY = "<html><body>Nexus HTML error page</body></html>\n";
const BAD_GATEWAY_BODY = "Bad Gateway\n";

interface FakeRoute {
  status: number;
  contentType?: string;
  body?: string;
}

interface FakeUpstream {
  readonly port: number;
  readonly server: Server;
  readonly routes: Map<string, FakeRoute>;
  readonly received: Array<{ path: string; headers: IncomingHttpHeaders }>;
}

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

async function startFakeUpstream(): Promise<FakeUpstream> {
  const port = await allocateRandomPort();
  const routes = new Map<string, FakeRoute>();
  const received: Array<{ path: string; headers: IncomingHttpHeaders }> = [];
  const server = createServer((req, res) => {
    const path = req.url ?? "/";
    received.push({ path, headers: req.headers });
    const route = routes.get(path);
    if (!route) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("fake: not found\n");
      return;
    }
    res.writeHead(route.status, { "Content-Type": route.contentType ?? "text/plain" });
    res.end(route.body ?? "");
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { port, server, routes, received };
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

function cacheMetaDir(cacheDir: string): string {
  return join(cacheDir, "local-proxy", "meta");
}

function findCacheEntries(cacheDir: string): Array<{ blobPath: string; headerPath: string }> {
  const metaDir = cacheMetaDir(cacheDir);
  const entries: Array<{ blobPath: string; headerPath: string }> = [];
  let shards: string[] = [];
  try {
    shards = readdirSync(metaDir);
  } catch {
    return entries;
  }
  for (const shard of shards) {
    const shardPath = join(metaDir, shard);
    let files: string[] = [];
    try {
      files = readdirSync(shardPath);
    } catch {
      continue;
    }
    for (const fileName of files) {
      if (fileName.endsWith(".body.json")) {
        entries.push({
          blobPath: join(shardPath, fileName),
          headerPath: join(shardPath, `${fileName.slice(0, -".body.json".length)}.hdr.json`),
        });
      }
    }
  }
  return entries;
}

function ageCacheEntry(cacheDir: string): void {
  const entries = findCacheEntries(cacheDir);
  assert.ok(entries.length === 1, `expected exactly one cached entry, found ${entries.length}`);
  const header = JSON.parse(readFileSync(entries[0].headerPath, "utf8")) as { ts: number };
  header.ts = Date.now() / 1000 - 10_000;
  writeFileSync(entries[0].headerPath, JSON.stringify(header), "utf8");
}

function overwriteCacheBlob(cacheDir: string, body: string): void {
  const entries = findCacheEntries(cacheDir);
  assert.ok(entries.length === 1, `expected exactly one cached entry, found ${entries.length}`);
  writeFileSync(entries[0].blobPath, body, "utf8");
}

describe("megabyte-local-proxy.ts Cargo sparse-index cache validation", () => {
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
  });

  async function spawnProxy(fake: FakeUpstream): Promise<{ base: string; cacheDir: string }> {
    const cacheDir = mkdtempSync(join(tmpdir(), "cargo-sparse-proxy-"));
    tempDirs.push(cacheDir);
    const port = await allocateRandomPort();
    const proc = spawn(NODE_BIN, ["--experimental-strip-types", LOCAL_PROXY_PATH], {
      env: {
        ...process.env,
        MEGABYTE_LOCAL_PROXY_PORT: String(port),
        MEGABYTE_CACHE_ROOT: cacheDir,
        MEGABYTE_NEXUS_URL: `http://127.0.0.1:${fake.port}`,
        MEGABYTE_UPSTREAM_ORIGIN_OVERRIDES: JSON.stringify({
          "cargo-proxy": `http://127.0.0.1:${fake.port}`,
          "cargo-crates-proxy": `http://127.0.0.1:${fake.port}`,
          "npm-proxy": `http://127.0.0.1:${fake.port}`,
        }),
      },
      stdio: "ignore",
    });
    children.push(proc);
    const base = `http://127.0.0.1:${port}`;
    await waitForHttpReady(`${base}/healthz`);
    return { base, cacheDir };
  }

  const SERDE_NEXUS = "/repository/cargo-proxy/se/rd/serde";
  const SERDE_UPSTREAM = "/se/rd/serde";

  it("accepts and caches a valid sparse index body, then serves it from cache", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);

    const cold = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(cold.status, 200);
    assert.equal(cold.headers.get("x-megabyte-cache"), "MISS-VIA-UPSTREAM");
    assert.equal(await cold.text(), SERDE_VALID_BODY);

    const warm = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(warm.status, 200);
    assert.equal(warm.headers.get("x-megabyte-cache"), "HIT-LOCAL-META");
    assert.equal(await warm.text(), SERDE_VALID_BODY);

    const entries = findCacheEntries(cacheDir);
    assert.equal(entries.length, 1);
    assert.equal(readFileSync(entries[0].blobPath, "utf8"), SERDE_VALID_BODY);
  });

  it("rejects and never caches an HTML 200 sparse response", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 200, contentType: "text/html", body: SERDE_HTML_BODY });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "text/html", body: SERDE_HTML_BODY });

    const { base, cacheDir } = await spawnProxy(fake);

    const res = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(res.status, 502);
    assert.equal(res.headers.get("x-megabyte-cache"), "MISS-ERROR");
    assert.equal(await res.text(), BAD_GATEWAY_BODY);
    assert.equal(findCacheEntries(cacheDir).length, 0);
  });

  it("recovers from an invalid cached entry via a valid upstream candidate", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);
    const first = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(first.status, 200);
    await first.text();

    overwriteCacheBlob(cacheDir, SERDE_HTML_BODY);

    const second = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("x-megabyte-cache"), "MISS-VIA-UPSTREAM");
    assert.equal(await second.text(), SERDE_VALID_BODY);

    const entries = findCacheEntries(cacheDir);
    assert.equal(entries.length, 1);
    assert.equal(readFileSync(entries[0].blobPath, "utf8"), SERDE_VALID_BODY);
  });

  it("returns an authoritative 404 over valid stale data", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);
    const first = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(first.status, 200);
    await first.text();

    ageCacheEntry(cacheDir);
    fake.routes.set(SERDE_UPSTREAM, { status: 404, body: "no such crate\n" });

    const res = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get("x-megabyte-cache"), "MISS-ERROR");
  });

  it("serves valid stale data on transient upstream failure", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);
    const first = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(first.status, 200);
    await first.text();

    ageCacheEntry(cacheDir);
    fake.routes.set(SERDE_NEXUS, { status: 500, body: "boom\n" });
    fake.routes.set(SERDE_UPSTREAM, { status: 500, body: "boom\n" });

    const res = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-megabyte-cache"), "HIT-LOCAL-STALE");
    assert.equal(await res.text(), SERDE_VALID_BODY);
  });

  it("returns sanitized 502 when a later invalid 200 arrives with invalid stale data", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);
    const first = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(first.status, 200);
    await first.text();

    overwriteCacheBlob(cacheDir, SERDE_HTML_BODY);
    ageCacheEntry(cacheDir);
    fake.routes.set(SERDE_NEXUS, { status: 200, contentType: "text/html", body: SERDE_HTML_BODY });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "text/html", body: SERDE_HTML_BODY });

    const res = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(res.status, 502);
    assert.equal(res.headers.get("x-megabyte-cache"), "MISS-ERROR");
    assert.equal(await res.text(), BAD_GATEWAY_BODY);
  });

  it("preserves the last non-200 status and body when stale data is invalid and upstream errors", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);
    const first = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(first.status, 200);
    await first.text();

    overwriteCacheBlob(cacheDir, SERDE_HTML_BODY);
    ageCacheEntry(cacheDir);
    fake.routes.set(SERDE_NEXUS, { status: 500, body: "boom\n" });
    fake.routes.set(SERDE_UPSTREAM, { status: 500, body: "boom\n" });

    const res = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(res.status, 500);
    assert.equal(res.headers.get("x-megabyte-cache"), "MISS-ERROR");
    assert.equal(await res.text(), "boom\n");
  });

  it("treats an unexpected 304 as a failure and only serves independently-validated stale data", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);
    const first = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(first.status, 200);
    await first.text();

    ageCacheEntry(cacheDir);
    fake.routes.set(SERDE_NEXUS, { status: 304 });
    fake.routes.set(SERDE_UPSTREAM, { status: 304 });

    const valid = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(valid.status, 200);
    assert.equal(valid.headers.get("x-megabyte-cache"), "HIT-LOCAL-STALE");
    assert.equal(await valid.text(), SERDE_VALID_BODY);

    overwriteCacheBlob(cacheDir, SERDE_HTML_BODY);
    const invalid = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(invalid.status, 502);
    assert.equal(invalid.headers.get("x-megabyte-cache"), "MISS-ERROR");
    assert.equal(await invalid.text(), BAD_GATEWAY_BODY);
  });

  it("strips client conditional validators and returns the validated representation", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base } = await spawnProxy(fake);

    const res = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`, {
      headers: {
        "If-None-Match": '"etag-abc"',
        "If-Modified-Since": "Wed, 21 Oct 2015 07:28:00 GMT",
      },
    });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), SERDE_VALID_BODY);

    const upstreamHit = fake.received.find((entry) => entry.path === SERDE_UPSTREAM);
    assert.ok(upstreamHit, "expected the fake upstream to receive the sparse request");
    assert.equal(upstreamHit.headers["if-none-match"], undefined);
    assert.equal(upstreamHit.headers["if-modified-since"], undefined);
  });

  it("serves HEAD with no body and still caches the validated entry", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, { status: 200, contentType: "application/json", body: SERDE_VALID_BODY });

    const { base, cacheDir } = await spawnProxy(fake);

    const head = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("x-megabyte-cache"), "MISS-VIA-UPSTREAM");
    assert.equal(await head.text(), "");

    const get = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(get.status, 200);
    assert.equal(get.headers.get("x-megabyte-cache"), "HIT-LOCAL-META");
    assert.equal(await get.text(), SERDE_VALID_BODY);
    assert.equal(findCacheEntries(cacheDir).length, 1);
  });

  it("validates all four Cargo path shapes, matching crate names case-insensitively", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    const { base } = await spawnProxy(fake);

    const shapes: Array<{ path: string; name: string; nexus: string; upstream: string }> = [
      { path: "1/a", name: "a", nexus: "/repository/cargo-proxy/1/a", upstream: "/1/a" },
      { path: "2/ab", name: "ab", nexus: "/repository/cargo-proxy/2/ab", upstream: "/2/ab" },
      { path: "3/a/abc", name: "abc", nexus: "/repository/cargo-proxy/3/a/abc", upstream: "/3/a/abc" },
      { path: "ab/cd/abcd", name: "abcd", nexus: "/repository/cargo-proxy/ab/cd/abcd", upstream: "/ab/cd/abcd" },
    ];

    for (const shape of shapes) {
      const body = `{"name":"${shape.name}","vers":"1.0.0"}\n`;
      fake.routes.set(shape.nexus, { status: 404 });
      fake.routes.set(shape.upstream, { status: 200, contentType: "application/json", body });
      const res = await fetch(`${base}/repository/cargo-proxy/${shape.path}`);
      assert.equal(res.status, 200, `shape ${shape.path} should be accepted`);
      assert.equal(await res.text(), body);
    }

    // Case-insensitive name match.
    fake.routes.set(SERDE_NEXUS, { status: 404 });
    fake.routes.set(SERDE_UPSTREAM, {
      status: 200,
      contentType: "application/json",
      body: '{"name":"SERDE","vers":"1.0.0"}\n',
    });
    const upper = await fetch(`${base}/repository/cargo-proxy/se/rd/serde`);
    assert.equal(upper.status, 200);
    await upper.text();

    // Mismatched crate name is rejected (uses a fresh path to avoid the cache).
    fake.routes.set("/repository/cargo-proxy/zz/qq/zzqq", { status: 500, body: "boom\n" });
    fake.routes.set("/zz/qq/zzqq", {
      status: 200,
      contentType: "application/json",
      body: '{"name":"other-crate","vers":"1.0.0"}\n',
    });
    const mismatch = await fetch(`${base}/repository/cargo-proxy/zz/qq/zzqq`);
    assert.equal(mismatch.status, 502);
    await mismatch.text();
  });

  it("keeps first-party npm resolution in Nexus", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    const packagePath = "@theme.tools/fixture";
    fake.routes.set(`/${packagePath}`, { status: 200, contentType: "application/json", body: "{}" });
    const { base } = await spawnProxy(fake);
    const response = await fetch(`${base}/repository/npm-proxy/${packagePath}`);
    assert.equal(response.status, 404);
    assert.ok(fake.received.some(({ path }) => path === `/repository/npm-proxy/${packagePath}`));
    assert.ok(!fake.received.some(({ path }) => path === `/${packagePath}`));
    await response.text();
  });

  it("rejects HTML npm responses even when both suppliers return 200", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    const html = { status: 200, contentType: "text/html; charset=utf-8", body: "<html>sign in</html>" };
    fake.routes.set("/repository/npm-proxy/fixture", html);
    fake.routes.set("/fixture", html);
    const { base } = await spawnProxy(fake);
    const response = await fetch(`${base}/repository/npm-proxy/fixture`);
    assert.equal(response.status, 502);
    assert.notEqual(await response.text(), html.body);
    assert.ok(fake.received.some(({ path }) => path === "/fixture"));
  });

  it("preserves generated Cargo config and unrelated crate-download routes", async () => {
    const fake = await startFakeUpstream();
    servers.push(fake.server);
    const downloadBody = "\u0000\u0001\u0002binary crate bytes";
    fake.routes.set("/repository/cargo-crates-proxy/crates/serde/serde-1.0.0.crate", {
      status: 200,
      contentType: "application/octet-stream",
      body: downloadBody,
    });

    const { base } = await spawnProxy(fake);

    const config = await fetch(`${base}/repository/cargo-proxy/config.json`);
    assert.equal(config.status, 200);
    assert.equal(config.headers.get("x-megabyte-cache"), "HIT-LOCAL-CARGO-CONFIG");

    const dl = await fetch(`${base}/repository/cargo-crates-proxy/crates/serde/serde-1.0.0.crate`);
    assert.equal(dl.status, 200);
    assert.equal(await dl.text(), downloadBody);
  });
});

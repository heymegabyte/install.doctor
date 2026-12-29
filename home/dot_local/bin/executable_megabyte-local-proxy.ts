#!/usr/bin/env -S node --experimental-strip-types
/**
 * Loopback Pass-Through Artifact Cache Proxy (127.0.0.1:4880).
 *
 * Tier 1: Local content-addressed disk cache (~/.cache/megabyte/local-proxy) with bounded LRU pruning.
 * Tier 2: Central Sonatype Nexus pass-through proxy (https://nexus.megabyte.space).
 * Tier 3: Canonical upstream registries (npmjs.org, pypi.org, proxy.golang.org, crates.io, maven.org, ubuntu.com).
 *
 * Exposes /healthz, /stats (JSON), and /metrics (Prometheus text format 0.0.4).
 */

import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  lstatSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { lstat, readdir, unlink } from "node:fs/promises";
import { setImmediate as yieldToRequests } from "node:timers/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";

interface ProxyConfiguration {
  readonly host: string;
  readonly port: number;
  readonly localBaseUrl: string;
  readonly nexusBaseUrl: string;
  readonly cacheRootDir: string;
  readonly blobsDir: string;
  readonly metadataDir: string;
  readonly metadataFreshTtlSeconds: number;
  readonly maxCacheBytes: number;
  readonly upstreamTimeoutMs: number;
  readonly upstreamOriginOverrides: Readonly<Record<string, string>>;
}

interface CacheEntryMetadata {
  readonly content_type: string;
  readonly ts: number;
  readonly source: string;
}

interface RepositoryStatsCounter {
  hits: number;
  misses: number;
  bytes: number;
}

interface ProxyTelemetryCounters {
  "HIT-LOCAL": number;
  "HIT-LOCAL-META": number;
  "HIT-LOCAL-STALE": number;
  "HIT-LOCAL-CARGO-CONFIG": number;
  "MISS-VIA-NEXUS": number;
  "MISS-VIA-UPSTREAM": number;
  "MISS-ERROR": number;
  bytes_served_local: number;
  bytes_served_remote: number;
  evictions_total: number;
  readonly by_repo: Record<string, RepositoryStatsCounter>;
}

interface RemoteFetchResult {
  readonly status: number;
  readonly contentType: string;
  readonly body: Buffer;
  readonly contentRange?: string;
  readonly accessSignIn?: true;
}

interface UpstreamCandidate {
  readonly tag: "MISS-VIA-NEXUS" | "MISS-VIA-UPSTREAM";
  readonly targetUrl: string;
}

const UPSTREAM_REGISTRY_ORIGINS: Readonly<Record<string, string>> = {
  "npm-group": "https://registry.npmjs.org",
  "npm-proxy": "https://registry.npmjs.org",
  "pypi-group": "https://pypi.org",
  "pypi-proxy": "https://pypi.org",
  "pypi-files": "https://files.pythonhosted.org",
  "go-group": "https://proxy.golang.org",
  "go-proxy": "https://proxy.golang.org",
  "rubygems-group": "https://rubygems.org",
  "cargo-proxy": "https://index.crates.io",
  "cargo-crates-proxy": "https://static.crates.io",
  "maven-public": "https://repo1.maven.org/maven2",
  "maven-central": "https://repo1.maven.org/maven2",
  "nuget-group": "https://api.nuget.org",
  "apt-ubuntu": "http://archive.ubuntu.com/ubuntu",
  "apt-security": "http://security.ubuntu.com/ubuntu",
};

const IMMUTABLE_ARTIFACT_SUFFIXES: readonly string[] = [
  ".tgz",
  ".tar.gz",
  ".tar.xz",
  ".tar.bz2",
  ".tar.zst",
  ".whl",
  ".zip",
  ".jar",
  ".pom",
  ".crate",
  ".deb",
  ".udeb",
  ".ddeb",
  ".nupkg",
  ".snupkg",
  ".mod",
  ".woff2",
  ".safetensors",
  ".gguf",
];

const MUTABLE_INDEX_SUFFIXES: readonly string[] = [
  "packages.gz",
  "packages.xz",
  "contents-amd64.gz",
  "by-hash",
];

const FORWARDED_CLIENT_HEADERS: readonly string[] = [
  "accept",
  "npm-scope",
  "npm-session",
  "pacote-version",
  "pacote-req-type",
  "pacote-pkg-id",
];

function resolveConfiguration(): ProxyConfiguration {
  const host = process.env.MEGABYTE_LOCAL_PROXY_HOST ?? "127.0.0.1";
  const port = Number.parseInt(process.env.MEGABYTE_LOCAL_PROXY_PORT ?? "4880", 10) || 4880;
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("The package proxy must bind a literal loopback address.");
  }
  let nexus: URL;
  try {
    nexus = new URL(process.env.MEGABYTE_NEXUS_URL ?? "https://nexus.megabyte.space");
  } catch {
    throw new Error("Nexus requires a valid origin URL.");
  }
  const localNexus = nexus.hostname === "127.0.0.1" || nexus.hostname === "[::1]";
  if (nexus.username || nexus.password || nexus.pathname !== "/" || nexus.search || nexus.hash ||
      !(nexus.protocol === "https:" || (nexus.protocol === "http:" && localNexus))) {
    throw new Error("Nexus requires a credential-free HTTPS origin or an HTTP loopback origin.");
  }
  const nexusBaseUrl = nexus.origin;
  const baseCacheRoot = process.env.MEGABYTE_CACHE_ROOT ?? join(homedir(), ".cache", "megabyte");
  const cacheRootDir = join(baseCacheRoot, "local-proxy");
  const metadataFreshTtlSeconds =
    Number.parseInt(process.env.MEGABYTE_LOCAL_PROXY_META_TTL ?? "300", 10) || 300;
  const maxCacheBytes =
    Number.parseInt(process.env.MEGABYTE_LOCAL_PROXY_MAX_BYTES ?? String(10 * 1024 * 1024 * 1024), 10) ||
    10 * 1024 * 1024 * 1024;
  const upstreamTimeoutMs =
    Number.parseInt(process.env.MEGABYTE_LOCAL_PROXY_TIMEOUT_MS ?? "20000", 10) || 20_000;

  let upstreamOriginOverrides: Record<string, string> = {};
  try {
    upstreamOriginOverrides = JSON.parse(process.env.MEGABYTE_UPSTREAM_ORIGIN_OVERRIDES ?? "{}") as Record<
      string,
      string
    >;
  } catch {
    upstreamOriginOverrides = {};
  }

  return {
    host,
    port,
    localBaseUrl: `http://${host === "::1" ? "[::1]" : host}:${port}`,
    nexusBaseUrl,
    cacheRootDir,
    blobsDir: join(cacheRootDir, "blobs"),
    metadataDir: join(cacheRootDir, "meta"),
    metadataFreshTtlSeconds,
    maxCacheBytes,
    upstreamTimeoutMs,
    upstreamOriginOverrides,
  };
}

const CONFIG = resolveConfiguration();
const SOURCE_SHA256 = createHash("sha256").update(readFileSync(new URL(import.meta.url))).digest("hex");
const npmName = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
const privateNpmNames = new Set(
  (process.env.MEGABYTE_NPM_PRIVATE_NAMES ?? "").split(",").map((name) => name.trim()).filter(Boolean),
);
for (const name of privateNpmNames) {
  if (!npmName.test(name)) throw new Error("MEGABYTE_NPM_PRIVATE_NAMES contains an invalid npm name");
}
// Retain the earlier unscoped package inventory when a host adopts the private-name policy.
for (const item of (process.env.MEGABYTE_NPM_RESERVED_NAMES ?? "").split(",")) {
  const name = item.trim();
  if (!name) continue;
  if (name.startsWith("@") || !npmName.test(name)) {
    throw new Error("MEGABYTE_NPM_RESERVED_NAMES contains an invalid unscoped npm name");
  }
  privateNpmNames.add(name);
}
const nexusOnlyNpmScopes = new Set([
  "@theme-tools", "@theme.tools",
  ...(process.env.MEGABYTE_NPM_NEXUS_ONLY_SCOPES ?? "").split(",").map((name) => name.trim()).filter(Boolean),
]);
for (const scope of nexusOnlyNpmScopes) {
  if (!/^@[a-z0-9][a-z0-9._~-]*$/.test(scope)) {
    throw new Error("MEGABYTE_NPM_NEXUS_ONLY_SCOPES contains an invalid npm scope");
  }
}
const START_TIME_SECONDS = Date.now() / 1000;

mkdirSync(CONFIG.blobsDir, { recursive: true });
mkdirSync(CONFIG.metadataDir, { recursive: true });
mkdirSync(join(CONFIG.cacheRootDir, "logs"), { recursive: true });

const COUNTERS: ProxyTelemetryCounters = {
  "HIT-LOCAL": 0,
  "HIT-LOCAL-META": 0,
  "HIT-LOCAL-STALE": 0,
  "HIT-LOCAL-CARGO-CONFIG": 0,
  "MISS-VIA-NEXUS": 0,
  "MISS-VIA-UPSTREAM": 0,
  "MISS-ERROR": 0,
  bytes_served_local: 0,
  bytes_served_remote: 0,
  evictions_total: 0,
  by_repo: {},
};

let writesSinceLastPrune = 0;

function recordProxyOutcome(
  cacheResult:
    | "HIT-LOCAL"
    | "HIT-LOCAL-META"
    | "HIT-LOCAL-STALE"
    | "HIT-LOCAL-CARGO-CONFIG"
    | "MISS-VIA-NEXUS"
    | "MISS-VIA-UPSTREAM"
    | "MISS-ERROR",
  repositoryName: string | null,
  byteLength: number,
): void {
  COUNTERS[cacheResult] += 1;
  if (cacheResult.startsWith("HIT")) {
    COUNTERS.bytes_served_local += byteLength;
  } else if (cacheResult.startsWith("MISS-VIA")) {
    COUNTERS.bytes_served_remote += byteLength;
  }
  if (repositoryName) {
    const repoStats = COUNTERS.by_repo[repositoryName] ?? { hits: 0, misses: 0, bytes: 0 };
    if (cacheResult.startsWith("HIT")) {
      repoStats.hits += 1;
    } else {
      repoStats.misses += 1;
    }
    repoStats.bytes += byteLength;
    COUNTERS.by_repo[repositoryName] = repoStats;
  }
}

function isImmutableArtifact(repositoryName: string, relativePath: string): boolean {
  const cleanPath = (relativePath.split("?", 1)[0] ?? "").toLowerCase();
  if (repositoryName === "pypi-files" || repositoryName === "cargo-crates-proxy") {
    return true;
  }
  if (IMMUTABLE_ARTIFACT_SUFFIXES.some((suffix) => cleanPath.endsWith(suffix))) {
    if (MUTABLE_INDEX_SUFFIXES.some((mutableSuffix) => cleanPath.endsWith(mutableSuffix))) {
      return false;
    }
    return true;
  }
  if (repositoryName === "npm-group" || repositoryName === "npm-proxy") {
    return cleanPath.includes("/-/") && cleanPath.endsWith(".tgz");
  }
  if (
    (repositoryName === "go-group" || repositoryName === "go-proxy") &&
    (cleanPath.endsWith(".info") || cleanPath.endsWith(".mod") || cleanPath.endsWith(".zip"))
  ) {
    return true;
  }
  return false;
}

function resolveCachePaths(baseDirectory: string, cacheKey: string): { readonly blobPath: string; readonly headerPath: string } {
  const digest = createHash("sha256").update(cacheKey).digest("hex");
  const shardDirectory = join(baseDirectory, digest.slice(0, 2));
  mkdirSync(shardDirectory, { recursive: true });
  const payloadExtension = baseDirectory === CONFIG.metadataDir ? ".body.json" : ".bin";
  return {
    blobPath: join(shardDirectory, `${digest}${payloadExtension}`),
    headerPath: join(shardDirectory, `${digest}.hdr.json`),
  };
}

async function* cacheBlobPaths(directory: string): AsyncGenerator<string> {
  const shards = await readdir(directory, { withFileTypes: true });
  for (const shard of shards) {
    if (!shard.isDirectory() || !/^[a-f0-9]{2}$/.test(shard.name)) {
      continue;
    }
    const shardPath = join(directory, shard.name);
    const files = await readdir(shardPath, { withFileTypes: true }).catch(() => []);
    for (const file of files) {
      if (file.isFile() && file.name.startsWith(shard.name) && /^[a-f0-9]{64}\.bin$/.test(file.name)) {
        yield join(shardPath, file.name);
      }
    }
  }
}

async function pruneLegacyMetadataBinFiles(): Promise<void> {
  for await (const blobPath of cacheBlobPaths(CONFIG.metadataDir)) {
    await unlink(blobPath).catch(() => undefined);
  }
}

function writeAtomically(targetPath: string, payload: Buffer): void {
  const parentDir = dirname(targetPath);
  mkdirSync(parentDir, { recursive: true });
  const tempPath = join(parentDir, `.tmp-${process.pid}-${randomBytes(6).toString("hex")}`);
  try {
    writeFileSync(tempPath, payload);
    renameSync(tempPath, targetPath);
  } catch {
    try {
      unlinkSync(tempPath);
    } catch {
      // Ignore cleanup race on failed atomic write.
    }
  }
}

async function pruneBlobCacheIfOverBudget(): Promise<void> {
  const entries = [];
  let totalBytes = 0;
  for await (const blobPath of cacheBlobPaths(CONFIG.blobsDir)) {
    const recorded = await lstat(blobPath).catch(() => undefined);
    if (recorded?.isFile()) {
      totalBytes += recorded.size;
      entries.push({ blobPath, recorded });
    }
  }
  if (totalBytes <= CONFIG.maxCacheBytes) {
    return;
  }

  const targetBytes = Math.floor(CONFIG.maxCacheBytes * 0.85);
  entries.sort((a, b) => a.recorded.mtimeMs - b.recorded.mtimeMs);
  for (const { blobPath, recorded } of entries) {
    if (totalBytes <= targetBytes) {
      break;
    }
    await yieldToRequests();
    try {
      // Keep the revision check and both removals in one event-loop turn.
      const current = lstatSync(blobPath);
      if (current.dev !== recorded.dev || current.ino !== recorded.ino ||
          current.mtimeMs !== recorded.mtimeMs || current.size !== recorded.size) {
        continue;
      }
      unlinkSync(blobPath);
      totalBytes -= recorded.size;
      COUNTERS.evictions_total += 1;
      unlinkSync(blobPath.slice(0, -4) + ".hdr.json");
    } catch {
      // An entry can disappear while the catalog is being scanned.
    }
  }
}

let pruneRunning = false;
let prunePending = false;

function requestCachePrune(): void {
  prunePending = true;
  if (pruneRunning) {
    return;
  }
  pruneRunning = true;
  void (async () => {
    try {
      while (prunePending) {
        prunePending = false;
        await pruneBlobCacheIfOverBudget().catch(() => undefined);
      }
    } finally {
      pruneRunning = false;
    }
  })();
}

function rewriteRegistryMetadata(
  repositoryName: string,
  relativePath: string,
  contentType: string,
  body: Buffer,
): Buffer {
  const normalizedType = contentType.toLowerCase();
  if (
    (repositoryName === "npm-group" || repositoryName === "npm-proxy") &&
    (normalizedType.includes("json") || !isImmutableArtifact(repositoryName, relativePath))
  ) {
    const text = body
      .toString("utf8")
      .replaceAll(`${CONFIG.nexusBaseUrl}/repository/npm-group/`, `${CONFIG.localBaseUrl}/repository/npm-group/`)
      .replaceAll(`${CONFIG.nexusBaseUrl}/repository/npm-proxy/`, `${CONFIG.localBaseUrl}/repository/npm-group/`)
      .replaceAll("https://registry.npmjs.org/", `${CONFIG.localBaseUrl}/repository/npm-group/`);
    return Buffer.from(text, "utf8");
  }
  if (
    (repositoryName === "pypi-group" || repositoryName === "pypi-proxy") &&
    (normalizedType.includes("html") || normalizedType.includes("json") || relativePath.includes("simple"))
  ) {
    const text = body
      .toString("utf8")
      .replaceAll(`${CONFIG.nexusBaseUrl}/repository/pypi-group/`, `${CONFIG.localBaseUrl}/repository/pypi-group/`)
      .replaceAll(`${CONFIG.nexusBaseUrl}/repository/pypi-proxy/`, `${CONFIG.localBaseUrl}/repository/pypi-group/`)
      .replaceAll("https://files.pythonhosted.org/", `${CONFIG.localBaseUrl}/pypi-files/`);
    return Buffer.from(text, "utf8");
  }
  return body;
}

// Cargo sparse crate-index paths use Cargo's prefix layout:
//   1/{name}, 2/{name}, 3/{first}/{name}, {first-two}/{next-two}/{name}.
// Returns the crate name from the final segment, or null when the request is not
// a scoped sparse-index metadata path (config.json, crate downloads, other repos).
function cargoSparseIndexCrateName(repositoryName: string, relativePath: string): string | null {
  if (repositoryName !== "cargo-proxy") {
    return null;
  }
  const cleanPath = relativePath.split("?", 1)[0] ?? "";
  if (cleanPath === "config.json" || cleanPath.length === 0) {
    return null;
  }
  const segments = cleanPath.split("/");
  if (segments.some((segment) => segment.length === 0)) {
    return null;
  }
  const crateName = segments[segments.length - 1] ?? "";
  if (segments.length === 2) {
    const prefix = segments[0] ?? "";
    if ((prefix === "1" && crateName.length === 1) || (prefix === "2" && crateName.length === 2)) {
      return crateName;
    }
    return null;
  }
  if (segments.length === 3) {
    const first = segments[0] ?? "";
    const second = segments[1] ?? "";
    if (first === "3" && second.length === 1 && crateName.length === 3) {
      return crateName;
    }
    if (first.length === 2 && second.length === 2 && crateName.length >= 4) {
      return crateName;
    }
    return null;
  }
  return null;
}

function isValidCargoSparseIndexBody(body: Buffer, expectedCrateName: string): boolean {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return false;
  }
  const withoutFinalNewline = text.replace(/(?:\r?\n)+$/, "");
  if (withoutFinalNewline.length === 0) {
    return false;
  }
  const records = withoutFinalNewline.split(/\r?\n/);
  for (const record of records) {
    if (record.length === 0) {
      return false;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(record);
    } catch {
      return false;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return false;
    }
    const entry = parsed as Record<string, unknown>;
    const name = entry.name;
    const vers = entry.vers;
    if (typeof name !== "string" || name.length === 0) {
      return false;
    }
    if (typeof vers !== "string" || vers.length === 0) {
      return false;
    }
    if (name.toLowerCase() !== expectedCrateName.toLowerCase()) {
      return false;
    }
  }
  return true;
}

function rewritePrivateNpmMetadata(body: Buffer): Buffer {
  const nexus = new URL(CONFIG.nexusBaseUrl);
  const prefix = "/repository/npm-hosted/";
  function visit(value: unknown): void {
    if (!value || typeof value !== "object") return;
    for (const [field, nested] of Object.entries(value)) {
      if (field !== "tarball" || typeof nested !== "string") {
        visit(nested);
        continue;
      }
      const target = new URL(nested, nexus);
      if (target.origin !== nexus.origin || target.username || target.password || !target.pathname.startsWith(prefix)) {
        throw new Error("Invalid private npm artifact URL");
      }
      Object.defineProperty(value, field, { value: CONFIG.localBaseUrl + target.pathname + target.search });
    }
  }
  const document: unknown = JSON.parse(body.toString("utf8"));
  visit(document);
  return Buffer.from(JSON.stringify(document));
}

function isNpmHtml(repositoryName: string, contentType: string | undefined): boolean {
  return ["npm-group", "npm-proxy", "npm-hosted"].includes(repositoryName) &&
    /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType?.trim() ?? "");
}

function nexusAccessHeaders(
  target: URL,
  purpose: "npm" | "public" | "apt",
): Record<string, string> {
  const directory = process.env.CREDENTIALS_DIRECTORY;
  if (!directory || target.origin !== "https://nexus.megabyte.space" ||
      target.username || target.password || target.hash) return {};

  const path = decodeURIComponent(target.pathname);
  if (path.includes("%") || path.includes("\\") || path.split("/").some((segment) => segment === "." || segment === "..")) return {};
  const aptArtifact = /^\/repository\/(apt-ubuntu-proxy|apt-security-proxy)\/(dists|pool)\/(.+)$/.exec(target.pathname);
  const allowed = purpose === "apt"
    ? !target.search && aptArtifact?.[3].split("/").every((segment) => /^[a-zA-Z0-9_+.~:-]+$/.test(decodeURIComponent(segment)))
    : purpose === "npm"
      ? target.pathname.startsWith("/repository/npm-hosted/")
      : /^\/repository\/(npm-group|pypi-group)\//.test(target.pathname);
  if (!allowed) return {};

  const prefix = purpose === "apt" ? "nexus-access" : `nexus-${purpose}-access`;
  const idFile = join(directory, prefix + "-client-id");
  const secretFile = join(directory, prefix + "-client-secret");
  if (!existsSync(idFile) && !existsSync(secretFile)) return {};
  const id = readFileSync(idFile, "utf8").trim();
  const secret = readFileSync(secretFile, "utf8").trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(id) || !/^[a-zA-Z0-9._-]+$/.test(secret)) {
    throw new Error("Invalid Nexus Access credentials");
  }
  return { "CF-Access-Client-Id": id, "CF-Access-Client-Secret": secret };
}

async function handlePrivateNpm(
  relativePath: string,
  req: IncomingMessage,
  res: ServerResponse,
  headOnly: boolean,
): Promise<void> {
  res.setHeader("Cache-Control", "no-store");
  const authorization = req.headers.authorization;
  if (!authorization) {
    sendBufferResponse(res, 401, "text/plain", Buffer.from("Private npm credentials required\n"), "PRIVATE-NEXUS", headOnly);
    return;
  }

  const abort = new AbortController();
  const cancelOnClose = () => { if (!res.writableFinished) abort.abort(); };
  res.once("close", cancelOnClose);
  try {
    const target = new URL(CONFIG.nexusBaseUrl + "/repository/npm-hosted/" + relativePath);
    const archive = target.pathname.endsWith(".tgz");
    const range = archive && !headOnly ? req.headers.range : undefined;
    if (range && !/^bytes=(?:[0-9]+-[0-9]*|-[0-9]+)$/.test(range)) {
      sendBufferResponse(res, 400, "text/plain", Buffer.from("Expected one byte range\n"), "PRIVATE-NEXUS", false);
      return;
    }
    const headers = {
      authorization,
      accept: req.headers.accept ?? "application/json",
      // Fetch already requests identity encoding for byte ranges.
      ...(!range && archive ? { "accept-encoding": "identity" } : {}),
      ...nexusAccessHeaders(target, "npm"),
      ...(range ? { range, ...(req.headers["if-range"] ? { "if-range": req.headers["if-range"] } : {}) } : {}),
    };
    const remote = await fetch(target, {
      method: headOnly ? "HEAD" : "GET",
      headers,
      redirect: "error",
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(CONFIG.upstreamTimeoutMs)]),
    });
    const contentType = remote.headers.get("content-type") ?? "application/octet-stream";
    const encoding = remote.headers.get("content-encoding");
    if (remote.ok && isNpmHtml("npm-hosted", contentType)) {
      await remote.body?.cancel();
      throw new Error("Unexpected HTML from private npm origin");
    }
    const challenge = remote.headers.get("www-authenticate");
    if (remote.status === 401 && challenge) res.setHeader("WWW-Authenticate", challenge);
    const reportedLength = remote.headers.get("content-length");
    const length = reportedLength && /^[0-9]+$/.test(reportedLength) ? reportedLength : undefined;
    const baseHeaders = {
      "Content-Type": contentType,
      "X-Megabyte-Cache": "PRIVATE-NEXUS",
      Connection: "close",
    };
    if (headOnly) {
      res.writeHead(remote.status, {
        ...baseHeaders,
        ...(!/json/i.test(contentType) && length && (!encoding || encoding === "identity") ?
          { "Content-Length": length } : {}),
      });
      res.end();
      return;
    }
    const contentRange = remote.headers.get("content-range") ?? "";
    if (archive && remote.ok) {
      const partial = /^bytes ([0-9]+)-([0-9]+)\/([0-9]+)$/.exec(contentRange);
      const [start, end, size] = (partial?.slice(1) ?? []).map(Number);
      const [requestedStart, requestedEnd] = range?.slice("bytes=".length).split("-") ?? [];
      const expectedStart = requestedStart === "" ? Math.max(size - Number(requestedEnd), 0) : Number(requestedStart);
      const expectedEnd = requestedStart === "" || requestedEnd === "" ?
        size - 1 : Math.min(Number(requestedEnd), size - 1);
      const validPartial = range && partial && [start, end, size].every(Number.isSafeInteger) &&
        start === expectedStart && end === expectedEnd && start <= end && end < size &&
        (!length || Number(length) === end - start + 1);
      if (!remote.body || (encoding && encoding !== "identity") ||
          (remote.status !== 200 && !(remote.status === 206 && validPartial))) {
        await remote.body?.cancel();
        throw new Error("Unexpected private npm artifact response");
      }
      res.writeHead(remote.status, {
        ...baseHeaders,
        ...(length ? { "Content-Length": length } : {}),
        ...(remote.status === 206 ? { "Content-Range": contentRange } : {}),
        ...(remote.headers.get("accept-ranges") === "bytes" ? { "Accept-Ranges": "bytes" } : {}),
      });
      await pipeline(remote.body, res);
      return;
    }
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    if (remote.body) {
      const reader = remote.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 16 * 1024 * 1024) {
          await reader.cancel();
          throw new Error("Private npm metadata exceeded the response limit");
        }
        chunks.push(value);
      }
    }
    const payload = Buffer.concat(chunks, bytes);
    const body = remote.ok && /json/i.test(contentType) ? rewritePrivateNpmMetadata(payload) : payload;
    const unsatisfiedRange = remote.status === 416 && range && /^bytes \*\/[0-9]+$/.test(contentRange);
    sendBufferResponse(res, remote.status, contentType, body, "PRIVATE-NEXUS", false,
      unsatisfiedRange ? contentRange : undefined);
  } catch {
    if (res.headersSent) res.destroy();
    else sendBufferResponse(res, 502, "text/plain", Buffer.from("Private npm origin unavailable\n"), "PRIVATE-NEXUS", headOnly);
  } finally {
    res.off("close", cancelOnClose);
  }
}

async function fetchUpstreamArtifact(
  targetUrl: string,
  incomingHeaders: IncomingMessage["headers"],
  range?: string,
  stripConditionalValidators = false,
): Promise<RemoteFetchResult> {
  const headers: Record<string, string> = {
    "user-agent":
      typeof incomingHeaders["user-agent"] === "string"
        ? incomingHeaders["user-agent"]
        : "MegabyteLocalProxy/2.0",
  };
  for (const headerName of FORWARDED_CLIENT_HEADERS) {
    const value = incomingHeaders[headerName];
    if (typeof value === "string" && value.length > 0) {
      headers[headerName] = value;
    }
  }
  if (stripConditionalValidators) {
    delete headers["if-none-match"];
    delete headers["if-modified-since"];
  }
  if (range) {
    headers.range = range;
    headers["accept-encoding"] = "identity";
    if (incomingHeaders["if-range"]) headers["if-range"] = incomingHeaders["if-range"];
  }
  const target = new URL(targetUrl);
  const accessHeaders = { ...nexusAccessHeaders(target, "public"), ...nexusAccessHeaders(target, "apt") };
  const response = await fetch(targetUrl, {
    method: "GET",
    headers: { ...headers, ...accessHeaders },
    redirect: Object.keys(accessHeaders).length ? "error" : "follow",
    signal: AbortSignal.timeout(CONFIG.upstreamTimeoutMs),
  });
  if (response.redirected) {
    const destination = new URL(response.url);
    if (destination.hostname.endsWith(".cloudflareaccess.com") &&
        destination.pathname.startsWith("/cdn-cgi/access/login/")) {
      await response.body?.cancel();
      return {
        status: 401,
        accessSignIn: true,
        contentType: "text/plain",
        body: Buffer.from("Package repository requires machine authentication\n"),
      };
    }
  }
  const arrayBuffer = await response.arrayBuffer();
  return {
    status: response.status,
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
    body: Buffer.from(arrayBuffer),
    contentRange: response.headers.get("content-range") ?? undefined,
  };
}

function sendBufferResponse(
  res: ServerResponse,
  statusCode: number,
  contentType: string,
  body: Buffer,
  cacheHeader: string,
  headOnly: boolean,
  contentRange?: string,
): void {
  if (res.destroyed || res.writableEnded) {
    return;
  }
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Content-Length": String(body.byteLength),
    "X-Megabyte-Cache": cacheHeader,
    ...(contentRange ? { "Content-Range": contentRange } : {}),
    Connection: "close",
  });
  if (headOnly || body.byteLength === 0) {
    res.end();
    return;
  }
  res.end(body);
}

async function readBoundedRequestBody(req: IncomingMessage, maxBytes = 268_435_456): Promise<Buffer> {
  return new Promise<Buffer>((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        rejectBody(new Error("Request payload exceeds maximum CAS blob size"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks)));
    req.on("error", rejectBody);
  });
}

async function handleProxyRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  res.on("error", () => {
    // Suppress client disconnect BrokenPipe/ECONNRESET noise.
  });

  const method = (req.method ?? "GET").toUpperCase();
  const rawPath = req.url ?? "/";
  const pathname = rawPath.split("?", 1)[0] ?? "/";

  // Turborepo Remote Cache status probe & CAS /v8/artifacts/:hash + /cas/v1/blobs/:sha256 (EPIC-36)
  if (pathname === "/v8/artifacts/status" && (method === "GET" || method === "HEAD")) {
    const statusPayload = Buffer.from(JSON.stringify({ status: "enabled" }), "utf8");
    sendBufferResponse(res, 200, "application/json", statusPayload, "HIT-LOCAL", method === "HEAD");
    return;
  }

  const casMatch = pathname.match(/^\/(?:v8\/artifacts|cas\/v1\/blobs)\/([a-fA-F0-9_-]{8,128})$/);
  if (casMatch?.[1] && (method === "GET" || method === "HEAD" || method === "PUT")) {
    const artifactHash = casMatch[1];
    const { blobPath, headerPath } = resolveCachePaths(CONFIG.blobsDir, `cas/${artifactHash}`);
    if (method === "PUT") {
      try {
        const body = await readBoundedRequestBody(req);
        writeAtomically(blobPath, body);
        const meta: CacheEntryMetadata = {
          content_type: "application/octet-stream",
          ts: Date.now() / 1000,
          source: "HIT-LOCAL",
        };
        writeAtomically(headerPath, Buffer.from(JSON.stringify(meta), "utf8"));
        const putResp = Buffer.from(
          JSON.stringify({ urls: [`${CONFIG.localBaseUrl}/v8/artifacts/${artifactHash}`] }),
          "utf8",
        );
        sendBufferResponse(res, 202, "application/json", putResp, "HIT-LOCAL", false);
      } catch {
        sendBufferResponse(res, 413, "text/plain", Buffer.from("Payload Too Large\n"), "MISS-ERROR", false);
      }
      return;
    }
    if (existsSync(blobPath)) {
      const payload = readFileSync(blobPath);
      recordProxyOutcome("HIT-LOCAL", "cas-turbo", payload.byteLength);
      sendBufferResponse(res, 200, "application/octet-stream", payload, "HIT-LOCAL", method === "HEAD");
      return;
    }
    sendBufferResponse(res, 404, "text/plain", Buffer.from("Artifact Not Found\n"), "MISS", method === "HEAD");
    return;
  }

  if (method !== "GET" && method !== "HEAD") {
    sendBufferResponse(res, 405, "text/plain", Buffer.from("Method Not Allowed\n"), "MISS", false);
    return;
  }
  const headOnly = method === "HEAD";

  // OSV / SLSA Supply-Chain Quarantine Gate (EPIC-39)
  if (
    /(?:event-stream[-@]3\.3\.6|ua-parser-js[-@]0\.7\.29|coa[-@]2\.0\.3|rc[-@]1\.2\.9|node-ipc[-@]10\.1\.1|malicious-test-pkg)/i.test(
      rawPath,
    )
  ) {
    const blockedBody = Buffer.from(
      JSON.stringify({
        error: "Blocked by OSV/SLSA supply-chain policy on :4880",
        path: rawPath,
      }),
      "utf8",
    );
    sendBufferResponse(res, 451, "application/json", blockedBody, "MISS-ERROR", headOnly);
    return;
  }

  if (rawPath === "/healthz") {
    const payload = Buffer.from(
      JSON.stringify({
        status: "ok",
        runtime: "node-typescript",
        source_sha256: SOURCE_SHA256,
        local_proxy: CONFIG.localBaseUrl,
        nexus_upstream: CONFIG.nexusBaseUrl,
        cache_root: CONFIG.cacheRootDir,
        max_cache_bytes: CONFIG.maxCacheBytes,
      }),
      "utf8",
    );
    sendBufferResponse(res, 200, "application/json", payload, "LOCAL-HEALTHZ", headOnly);
    return;
  }

  if (rawPath === "/stats") {
    const totalHits =
      COUNTERS["HIT-LOCAL"] +
      COUNTERS["HIT-LOCAL-META"] +
      COUNTERS["HIT-LOCAL-STALE"] +
      COUNTERS["HIT-LOCAL-CARGO-CONFIG"];
    const totalMisses = COUNTERS["MISS-VIA-NEXUS"] + COUNTERS["MISS-VIA-UPSTREAM"];
    const totalRequests = totalHits + totalMisses;
    const hitRatio = totalRequests > 0 ? Number((totalHits / totalRequests).toFixed(4)) : 0;
    const snapshot = {
      status: "ok",
      runtime: "node-typescript",
      uptime_seconds: Number((Date.now() / 1000 - START_TIME_SECONDS).toFixed(1)),
      total_requests: totalRequests,
      total_hits: totalHits,
      total_misses: totalMisses,
      hit_ratio: hitRatio,
      counters: {
        "HIT-LOCAL": COUNTERS["HIT-LOCAL"],
        "HIT-LOCAL-META": COUNTERS["HIT-LOCAL-META"],
        "HIT-LOCAL-STALE": COUNTERS["HIT-LOCAL-STALE"],
        "HIT-LOCAL-CARGO-CONFIG": COUNTERS["HIT-LOCAL-CARGO-CONFIG"],
        "MISS-VIA-NEXUS": COUNTERS["MISS-VIA-NEXUS"],
        "MISS-VIA-UPSTREAM": COUNTERS["MISS-VIA-UPSTREAM"],
        "MISS-ERROR": COUNTERS["MISS-ERROR"],
        bytes_served_local: COUNTERS.bytes_served_local,
        bytes_served_remote: COUNTERS.bytes_served_remote,
        evictions_total: COUNTERS.evictions_total,
      },
      by_repo: COUNTERS.by_repo,
    };
    sendBufferResponse(
      res,
      200,
      "application/json",
      Buffer.from(JSON.stringify(snapshot, null, 2), "utf8"),
      "LOCAL-STATS",
      headOnly,
    );
    return;
  }

  if (rawPath === "/metrics") {
    const metricKeys = [
      "HIT-LOCAL",
      "HIT-LOCAL-META",
      "HIT-LOCAL-STALE",
      "HIT-LOCAL-CARGO-CONFIG",
      "MISS-VIA-NEXUS",
      "MISS-VIA-UPSTREAM",
      "MISS-ERROR",
    ] as const;
    const lines: string[] = [
      "# HELP megabyte_local_proxy_requests_total Total proxy requests by cache result",
      "# TYPE megabyte_local_proxy_requests_total counter",
      ...metricKeys.map((key) => `megabyte_local_proxy_requests_total{result="${key}"} ${COUNTERS[key]}`),
      "# HELP megabyte_local_proxy_bytes_total Total bytes served by source",
      "# TYPE megabyte_local_proxy_bytes_total counter",
      `megabyte_local_proxy_bytes_total{source="local"} ${COUNTERS.bytes_served_local}`,
      `megabyte_local_proxy_bytes_total{source="remote"} ${COUNTERS.bytes_served_remote}`,
      "# HELP megabyte_local_proxy_evictions_total Total cached blobs evicted by LRU budget enforcement",
      "# TYPE megabyte_local_proxy_evictions_total counter",
      `megabyte_local_proxy_evictions_total ${COUNTERS.evictions_total}`,
    ];
    sendBufferResponse(
      res,
      200,
      "text/plain; version=0.0.4",
      Buffer.from(`${lines.join("\n")}\n`, "utf8"),
      "LOCAL-METRICS",
      headOnly,
    );
    return;
  }

  let repositoryName = "";
  let relativePath = "";
  if (rawPath.startsWith("/pypi-files/")) {
    repositoryName = "pypi-files";
    relativePath = rawPath.slice("/pypi-files/".length);
  } else if (rawPath.startsWith("/repository/")) {
    const remainder = rawPath.slice("/repository/".length);
    const slashIdx = remainder.indexOf("/");
    if (slashIdx === -1) {
      repositoryName = remainder;
      relativePath = "";
    } else {
      repositoryName = remainder.slice(0, slashIdx);
      relativePath = remainder.slice(slashIdx + 1);
    }
  } else {
    sendBufferResponse(res, 404, "text/plain", Buffer.from("Not Found\n"), "MISS", headOnly);
    return;
  }

  if (repositoryName === "cargo-proxy" && (relativePath.split("?", 1)[0] ?? "") === "config.json") {
    const cargoConfig = Buffer.from(
      JSON.stringify({
        dl: `${CONFIG.localBaseUrl}/repository/cargo-crates-proxy/crates/{crate}/{crate}-{version}.crate`,
        api: "https://crates.io",
      }),
      "utf8",
    );
    recordProxyOutcome("HIT-LOCAL-CARGO-CONFIG", repositoryName, cargoConfig.byteLength);
    sendBufferResponse(res, 200, "application/json", cargoConfig, "HIT-LOCAL-CARGO-CONFIG", headOnly);
    return;
  }

  const cargoSparseCrateName = cargoSparseIndexCrateName(repositoryName, relativePath);
  let nexusOnlyNpmScope = false;
  if (["npm-group", "npm-proxy", "npm-hosted"].includes(repositoryName)) {
    let path: string;
    try {
      path = decodeURIComponent(relativePath.split("?", 1)[0] ?? "");
    } catch {
      sendBufferResponse(res, 400, "text/plain", Buffer.from("Invalid npm URL\n"), "MISS-ERROR", headOnly);
      return;
    }
    const segments = path.split("/");
    if (/[\\%?#\x00-\x20\x7f]/.test(path) ||
      path.includes("//") || path.startsWith("/") ||
      segments.some((part) => part === "." || part === "..")) {
      sendBufferResponse(res, 400, "text/plain", Buffer.from("Invalid npm URL\n"), "MISS-ERROR", headOnly);
      return;
    }
    const depth = segments[0]?.startsWith("@") ? 2 : 1;
    const packageName = segments.slice(0, depth).join("/").toLowerCase();
    nexusOnlyNpmScope = depth === 2 && nexusOnlyNpmScopes.has(segments[0]?.toLowerCase() ?? "");
    if (repositoryName === "npm-hosted" || privateNpmNames.has(packageName)) {
      await handlePrivateNpm(relativePath, req, res, headOnly);
      return;
    }
  }

  const acceptHeader = typeof req.headers.accept === "string" ? req.headers.accept : "";
  const acceptDiscriminator =
    repositoryName.includes("npm") || repositoryName.includes("pypi") ? acceptHeader : "";
  const cacheKey = `${repositoryName}/${relativePath}|accept=${acceptDiscriminator}`;
  const immutable = isImmutableArtifact(repositoryName, relativePath);
  const debArtifact = repositoryName.startsWith("apt-") && (relativePath.split("?", 1)[0] ?? "").endsWith(".deb");
  const hasExpectedFormat = (body: Buffer): boolean =>
    !debArtifact || body.subarray(0, 8).equals(Buffer.from("!<arch>\n"));
  const { blobPath, headerPath } = resolveCachePaths(
    immutable ? CONFIG.blobsDir : CONFIG.metadataDir,
    cacheKey,
  );
  const range = debArtifact && !headOnly ? req.headers.range : undefined;
  if (range !== undefined) {
    const requested = /^bytes=(?:([0-9]+)-([0-9]*)|-([0-9]+))$/.exec(range);
    if (!requested) {
      sendBufferResponse(res, 400, "text/plain", Buffer.from("Expected one byte range\n"), "MISS", false);
      return;
    }

    if (req.headers["if-range"] === undefined && existsSync(blobPath) && existsSync(headerPath)) {
      let archive: Buffer | undefined;
      try {
        const candidate = readFileSync(blobPath);
        if (hasExpectedFormat(candidate)) archive = candidate;
      } catch {
        // Try the origin if the cached archive became unreadable.
      }
      if (archive) {
        const length = archive.byteLength;
        const suffix = requested[3];
        const start = suffix === undefined ? Number(requested[1]) : Math.max(0, length - Number(suffix));
        const end = suffix === undefined && requested[2] ? Math.min(Number(requested[2]), length - 1) : length - 1;
        if (start > end) {
          sendBufferResponse(res, 416, "text/plain", Buffer.alloc(0), "HIT-LOCAL", false, `bytes */${length}`);
          return;
        }
        const part = archive.subarray(start, end + 1);
        recordProxyOutcome("HIT-LOCAL", repositoryName, part.byteLength);
        sendBufferResponse(res, 206, "application/x-debian-package", part, "HIT-LOCAL", false, `bytes ${start}-${end}/${length}`);
        return;
      }
    }
    try {
      const remote = await fetchUpstreamArtifact(
        `${CONFIG.nexusBaseUrl}/repository/${repositoryName}/${relativePath}`,
        req.headers,
        range,
      );
      const contentRange = remote.contentRange;
      const partial = contentRange && /^bytes ([0-9]+)-([0-9]+)\/([0-9]+)$/.exec(contentRange);
      const partialLength = partial && Number(partial[2]) - Number(partial[1]) + 1;
      const validPartial = remote.status === 206 && partialLength === remote.body.length;
      const unsatisfiable = remote.status === 416 && /^bytes \*\/[0-9]+$/.test(contentRange ?? "");
      if (validPartial || unsatisfiable || (remote.status === 200 && hasExpectedFormat(remote.body))) {
        sendBufferResponse(res, remote.status, remote.contentType, remote.body, "BYPASS-RANGE", false, contentRange);
        return;
      }
      if (remote.status === 401 || remote.status === 403) {
        sendBufferResponse(res, remote.status, "text/plain", Buffer.from("Package repository authorization failed\n"), "MISS-ERROR", false);
        return;
      }
    } catch {
      // Preserve the client's configured fallback on a failed range fetch.
    }
    sendBufferResponse(res, 502, "text/plain", Buffer.from("Package range response unavailable\n"), "MISS-ERROR", false);
    return;
  }

  if (existsSync(blobPath) && existsSync(headerPath)) {
    try {
      const metadata = JSON.parse(readFileSync(headerPath, "utf8")) as CacheEntryMetadata;
      if (isNpmHtml(repositoryName, metadata.content_type)) throw new Error("Cached npm HTML response");
      const nowSeconds = Date.now() / 1000;
      if ((!nexusOnlyNpmScope || metadata.source === "MISS-VIA-NEXUS") &&
          (immutable || nowSeconds - metadata.ts < CONFIG.metadataFreshTtlSeconds)) {
        const cachedPayload = readFileSync(blobPath);
        if (cargoSparseCrateName !== null && !isValidCargoSparseIndexBody(cachedPayload, cargoSparseCrateName)) {
          throw new Error("Invalid cached Cargo sparse-index entry");
        }
        if (!hasExpectedFormat(cachedPayload)) throw new Error("Invalid cached Debian archive");
        if (immutable) {
          const nowDate = new Date();
          try {
            utimesSync(blobPath, nowDate, nowDate);
          } catch {
            // Best-effort LRU touch.
          }
        }
        const hitTag = immutable ? "HIT-LOCAL" : "HIT-LOCAL-META";
        recordProxyOutcome(hitTag, repositoryName, cachedPayload.byteLength);
        sendBufferResponse(
          res,
          200,
          metadata.content_type || (immutable ? "application/octet-stream" : "application/json"),
          cachedPayload,
          hitTag,
          headOnly,
        );
        return;
      }
    } catch {
      // Fall through to remote fetch if cached metadata is unreadable.
    }
  }

  const candidates: UpstreamCandidate[] = [];
  if (repositoryName !== "pypi-files") {
    candidates.push({
      tag: "MISS-VIA-NEXUS",
      targetUrl: `${CONFIG.nexusBaseUrl}/repository/${repositoryName}/${relativePath}`,
    });
  }
  const upstreamOrigin = CONFIG.upstreamOriginOverrides[repositoryName] ?? UPSTREAM_REGISTRY_ORIGINS[repositoryName];
  if (upstreamOrigin && !nexusOnlyNpmScope) {
    candidates.push({
      tag: "MISS-VIA-UPSTREAM",
      targetUrl: `${upstreamOrigin.replace(/\/+$/, "")}/${relativePath}`,
    });
  }

  let lastStatus = 502;
  let lastBody = Buffer.from("Bad Gateway\n", "utf8");

  let lastMissingStatus: number | null = null;
  let lastMissingBody = Buffer.alloc(0);

  for (const candidate of candidates) {
    try {
      const remote = await fetchUpstreamArtifact(
        candidate.targetUrl,
        req.headers,
        undefined,
        cargoSparseCrateName !== null,
      );
      if (nexusOnlyNpmScope && candidate.tag === "MISS-VIA-NEXUS" &&
          (remote.accessSignIn || remote.status === 401 || remote.status === 403)) {
        lastStatus = 502;
        lastBody = Buffer.from("Private npm registry authentication required. Use the approved Nexus credential route.\n", "utf8");
        continue;
      }
      if (remote.status === 200 && !hasExpectedFormat(remote.body)) continue;
      if (remote.status === 200) {
        if (isNpmHtml(repositoryName, remote.contentType)) continue;
        if (cargoSparseCrateName !== null && !isValidCargoSparseIndexBody(remote.body, cargoSparseCrateName)) {
          lastStatus = 502;
          lastBody = Buffer.from("Bad Gateway\n", "utf8");
          continue;
        }
        const rewrittenPayload = rewriteRegistryMetadata(
          repositoryName,
          relativePath,
          remote.contentType,
          remote.body,
        );
        writeAtomically(blobPath, rewrittenPayload);
        const entryMetadata: CacheEntryMetadata = {
          content_type: remote.contentType,
          ts: Date.now() / 1000,
          source: candidate.tag,
        };
        writeAtomically(headerPath, Buffer.from(JSON.stringify(entryMetadata), "utf8"));
        if (immutable) {
          writesSinceLastPrune += 1;
          if (writesSinceLastPrune >= 25) {
            writesSinceLastPrune = 0;
            requestCachePrune();
          }
        }
        recordProxyOutcome(candidate.tag, repositoryName, rewrittenPayload.byteLength);
        sendBufferResponse(res, 200, remote.contentType, rewrittenPayload, candidate.tag, headOnly);
        return;
      }
      if (cargoSparseCrateName !== null && remote.status === 304) {
        lastStatus = 502;
        lastBody = Buffer.from("Bad Gateway\n", "utf8");
        continue;
      }
      if (cargoSparseCrateName !== null && (remote.status === 404 || remote.status === 410 || remote.status === 451)) {
        lastMissingStatus = remote.status;
        lastMissingBody = remote.body;
      }
      lastStatus = remote.status;
      if (remote.body.byteLength > 0) {
        lastBody = remote.body;
      }
    } catch {
      continue;
    }
  }

  if (lastMissingStatus !== null) {
    recordProxyOutcome("MISS-ERROR", repositoryName, 0);
    sendBufferResponse(res, lastMissingStatus, "text/plain", lastMissingBody, "MISS-ERROR", headOnly);
    return;
  }

  if (existsSync(blobPath) && existsSync(headerPath)) {
    try {
      const metadata = JSON.parse(readFileSync(headerPath, "utf8")) as CacheEntryMetadata;
      if (isNpmHtml(repositoryName, metadata.content_type)) throw new Error("Cached npm HTML response");
      if (nexusOnlyNpmScope && metadata.source !== "MISS-VIA-NEXUS") {
        throw new Error("Nexus-only npm cache entry has no Nexus provenance");
      }
      const stalePayload = readFileSync(blobPath);
      if (cargoSparseCrateName !== null && !isValidCargoSparseIndexBody(stalePayload, cargoSparseCrateName)) {
        throw new Error("Invalid stale Cargo sparse-index entry");
      }
      if (!hasExpectedFormat(stalePayload)) throw new Error("Invalid stale Debian archive");
      recordProxyOutcome("HIT-LOCAL-STALE", repositoryName, stalePayload.byteLength);
      sendBufferResponse(
        res,
        200,
        metadata.content_type || "application/octet-stream",
        stalePayload,
        "HIT-LOCAL-STALE",
        headOnly,
      );
      return;
    } catch {
      // Ignore corrupt stale entry.
    }
  }

  recordProxyOutcome("MISS-ERROR", repositoryName, 0);
  sendBufferResponse(res, lastStatus, "text/plain", lastBody, "MISS-ERROR", headOnly);
}

const server = createServer((req, res) => {
  void handleProxyRequest(req, res);
});

server.listen(CONFIG.port, CONFIG.host, () => {
  void pruneLegacyMetadataBinFiles().catch(() => undefined);
  requestCachePrune();
});

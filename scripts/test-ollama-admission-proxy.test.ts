import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("origin admission enforces power, drain, and streaming bounds", { timeout: 18000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ollama-stream-test-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const tokenPath = join(directory, "token");
  const drainPath = join(directory, "drain");
  const powerPath = join(directory, "power-state");
  const powerMock = join(directory, "mock-darwin-power.mjs");
  writeFileSync(tokenPath, "fixture-token", { mode: 0o600 });
  writeFileSync(powerPath, "AC Power");
  writeFileSync(powerMock, `
    import childProcess from "node:child_process";
    import { readFileSync } from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const execFile = childProcess.execFile;
    Object.defineProperty(process, "platform", { value: "darwin" });
    childProcess.execFile = (file, args, options, callback) => {
      if (file !== "/usr/bin/pmset") return execFile(file, args, options, callback);
      const source = readFileSync(${JSON.stringify(powerPath)}, "utf8");
      setImmediate(() => callback(null, "Now drawing from '" + source + "'\\n", ""));
    };
    syncBuiltinESMExports();
  `);

  const { promise: upstreamClosed, resolve: markClosed } = Promise.withResolvers<void>();
  let upstreamRequests = 0;
  let inventoryRequests = 0;
  let inventoryMode: "valid" | "missing" | "malformed" | "unavailable" | "oversized" | "timeout" | "duplicate" | "drifted" = "valid";
  const models = [
    { name: "qwen2.5:7b-instruct", digest: "845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e" },
    { name: "nomic-embed-text:latest", digest: "0a109f422b47e3a30ba2b10eca18548e944e8a23073ee3f3e947efcf3c45e59f" },
    { name: "qwen2.5-coder:14b", digest: "9ec8897f747e246e970bc5cfdda85d22f1123dc2e3d34978a010a75968716849" },
  ];
  const upstream = createServer(async (request, response) => {
    if (request.url === "/api/tags") {
      inventoryRequests += 1;
      if (inventoryMode === "timeout") return;
      if (inventoryMode === "unavailable") response.writeHead(503);
      const value = inventoryMode === "malformed" ? "{"
        : inventoryMode === "oversized" ? " ".repeat(70000)
        : JSON.stringify({ models: inventoryMode === "missing" ? models.slice(1)
          : inventoryMode === "duplicate" ? [...models, models[0]]
          : inventoryMode === "drifted" ? [{ ...models[0], digest: "a".repeat(64) }, models[1]] : models });
      response.end(value);
      return;
    }
    upstreamRequests += 1;
    for (const header of ["authorization", "x-ollama-token", "cf-access-client-secret",
      "cf-access-jwt-assertion", "cookie", "x-forwarded-for"]) {
      assert.equal(request.headers[header], undefined, header);
    }
    if (upstreamRequests === 1) assert.equal(request.headers.accept, "application/x-ndjson");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(body.model, "qwen2.5:7b-instruct");
    if (request.url === "/api/generate") {
      assert.equal(body.options.num_ctx, upstreamRequests === 1 ? 2048 : 4096);
    } else {
      assert.equal(request.url, "/v1/chat/completions");
      assert.deepEqual(body.messages, [{ role: "user", content: "READY" }]);
    }
    assert.equal(body.options?.temperature ?? body.temperature, 0);
    assert.equal(body.keep_alive, upstreamRequests === 1 ? 0 : 1800);
    if (upstreamRequests === 1) response.once("close", markClosed);
    if (upstreamRequests === 5) return;
    response.write('{"partial":true}\n');
    if (upstreamRequests === 3) {
      await delay(100);
      response.destroy();
    }
    if (upstreamRequests === 4) {
      const ticker = setInterval(() => response.write('{"partial":true}\n'), 50);
      response.once("close", () => clearInterval(ticker));
    }
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(() => {
    upstream.closeAllConnections();
    upstream.close();
  });
  const upstreamAddress = upstream.address();
  assert(upstreamAddress && typeof upstreamAddress !== "string");

  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const proxyAddress = probe.address();
  assert(proxyAddress && typeof proxyAddress !== "string");
  await new Promise<void>((resolve, reject) =>
    probe.close((error) => error ? reject(error) : resolve()),
  );

  const proxy = spawn(process.execPath, ["--import", powerMock, "home/dot_local/libexec/executable_ollama-admission-proxy.mts"], {
    env: {
      ...process.env,
      OLLAMA_PROXY_PORT: String(proxyAddress.port),
      OLLAMA_PROXY_MODELS: models.slice(0, 2).map(({ name }) => name).join(","),
      OLLAMA_UPSTREAM_PORT: String(upstreamAddress.port),
      OLLAMA_PROXY_TIMEOUT_MS: "2000",
      OLLAMA_GATEWAY_TOKEN_FILE: tokenPath,
      OLLAMA_PROXY_DRAIN_FILE: drainPath,
    },
    stdio: "ignore",
  });
  t.after(() => proxy.kill());

  const origin = `http://127.0.0.1:${proxyAddress.port}`;
  const ready = AbortSignal.any([t.signal, AbortSignal.timeout(5000)]);
  try {
    while (!await fetch(`${origin}/healthz`, { signal: ready }).then((response) => response.ok, () => false)) {
      assert.equal(proxy.exitCode, null, "Proxy exited before its health endpoint was ready");
      assert.equal(proxy.signalCode, null, "Proxy was terminated before its health endpoint was ready");
      await delay(25, undefined, { signal: ready });
    }
  } catch (error) {
    if (ready.aborted) throw new Error("Proxy health endpoint did not become ready within five seconds", { cause: error });
    throw error;
  }

  const admission = (token?: string) => fetch(origin + "/admissionz", {
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  const unauthenticated = await admission();
  assert.equal(unauthenticated.status, 401);
  await unauthenticated.text();
  assert.equal(inventoryRequests, 0);
  const initialAdmission = await admission("fixture-token");
  assert.equal(initialAdmission.status, 200);
  await initialAdmission.text();
  for (const power of ["Battery Power", "Unknown"]) {
    writeFileSync(powerPath, power);
    await delay(2050);
    const denied = await admission("fixture-token");
    assert.equal(denied.status, 503);
    assert.deepEqual(await denied.json(), { draining: true, inFlight: 0, available: false });
    const refused = await fetch(origin + "/api/generate", {
      method: "POST",
      headers: { Authorization: "Bearer fixture-token", "Content-Type": "application/json" },
      body: JSON.stringify({ model: "qwen2.5:7b-instruct", prompt: "fixture" }),
    });
    assert.equal(refused.status, 503);
    await refused.text();
    assert.equal(upstreamRequests, 0);
  }
  writeFileSync(powerPath, "AC Power");
  await delay(2050);
  const recoveredPower = await admission("fixture-token");
  assert.equal(recoveredPower.status, 200);
  await recoveredPower.text();
  const catalog = (path: string, method = "GET") => fetch(origin + path, {
    method, headers: { Authorization: "Bearer fixture-token" },
  });
  const nativeCatalog = await catalog("/api/tags");
  assert.equal(nativeCatalog.status, 200);
  assert.deepEqual((await nativeCatalog.json()).models, models.slice(0, 2));
  const openAiCatalog = await catalog("/v1/models");
  assert.equal(openAiCatalog.status, 200);
  assert.deepEqual(await openAiCatalog.json(), {
    object: "list",
    data: models.slice(0, 2).map(({ name }) => ({ id: name, object: "model", created: 0, owned_by: "ollama" })),
  });
  const catalogHead = await catalog("/v1/models", "HEAD");
  assert.equal(catalogHead.status, 200);
  assert.equal(await catalogHead.text(), "");
  const excludedLocalModel = await fetch(origin + "/api/chat", {
    method: "POST",
    headers: { Authorization: "Bearer fixture-token", "Content-Type": "application/json" },
    body: JSON.stringify({ model: "qwen2.5-coder:14b", messages: [] }),
  });
  assert.equal(excludedLocalModel.status, 403);
  await excludedLocalModel.text();
  for (inventoryMode of ["missing", "malformed", "unavailable", "oversized", "timeout", "duplicate", "drifted"] as const) {
    const unavailable = await admission("fixture-token");
    assert.equal(unavailable.status, 503, inventoryMode);
    assert.equal((await unavailable.json()).available, false);
  }
  for (const path of ["/api/tags", "/v1/models"]) {
    const driftedCatalog = await catalog(path);
    assert.equal(driftedCatalog.status, 503);
    assert.equal((await driftedCatalog.json()).error, "Ollama local model inventory is unavailable");
  }
  const refusedDriftedModel = await fetch(origin + "/api/generate", {
    method: "POST",
    headers: { Authorization: "Bearer fixture-token", "Content-Type": "application/json" },
    body: JSON.stringify({ model: "qwen2.5:7b-instruct", prompt: "fixture" }),
  });
  assert.equal(refusedDriftedModel.status, 503);
  assert.equal(upstreamRequests, 0);
  inventoryMode = "valid";
  const recoveredAdmission = await admission("fixture-token");
  assert.equal(recoveredAdmission.status, 200);
  await recoveredAdmission.text();

  const tokenTimestamp = new Date("2026-01-01T00:00:00Z");
  utimesSync(tokenPath, tokenTimestamp, tokenTimestamp);
  const checkCredential = async (token: string) => {
    const response = await fetch(origin + "/api/delete", {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: "{}",
    });
    await response.text();
    return response.status;
  };
  assert.equal(await checkCredential("fixture-token"), 404);
  const replacement = join(directory, "replacement");
  writeFileSync(replacement, "rotated-token", { mode: 0o600 });
  utimesSync(replacement, tokenTimestamp, tokenTimestamp);
  renameSync(replacement, tokenPath);
  assert.equal(await checkCredential("fixture-token"), 401);
  assert.equal(await checkCredential("rotated-token"), 404);
  chmodSync(tokenPath, 0o644);
  assert.equal(await checkCredential("rotated-token"), 401);
  chmodSync(tokenPath, 0o600);
  const secretTarget = join(directory, "symlink-target");
  renameSync(tokenPath, secretTarget);
  symlinkSync(secretTarget, tokenPath);
  assert.equal(await checkCredential("rotated-token"), 401);
  unlinkSync(tokenPath);
  writeFileSync(tokenPath, "x".repeat(4097), { mode: 0o600 });
  assert.equal(await checkCredential("x".repeat(4097)), 401);
  rmSync(tokenPath);
  assert.equal(await checkCredential("rotated-token"), 401);
  writeFileSync(tokenPath, "fixture-token", { mode: 0o600 });

  for (const path of ["/api/pull", "/api/delete", "/api/push", "/api/%70ull"]) {
    const denied = await fetch(origin + path, {
      method: "POST",
      headers: { Authorization: "Bearer fixture-token" },
      body: "{}",
    });
    assert.equal(denied.status, 404);
    await denied.text();
  }
  assert.equal(upstreamRequests, 0);

  const unknown = await fetch(origin + "/api/generate", {
    method: "POST",
    headers: { Authorization: "Bearer fixture-token" },
    body: JSON.stringify({ model: "unapproved-model" }),
  });
  assert.equal(unknown.status, 403);
  await unknown.text();
  assert.equal(upstreamRequests, 0);

  const client = new AbortController();
  t.after(() => client.abort());
  const invalid = await fetch(`${origin}/api/generate`, {
    method: "POST",
    headers: { Authorization: "Bearer fixture-token" },
    body: JSON.stringify({ model: "qwen2.5:7b-instruct", options: { num_ctx: -1 } }),
  });
  assert.equal(invalid.status, 400);
  await invalid.text();
  assert.equal(upstreamRequests, 0);

  for (const fields of [{ keep_alive: "not-a-duration" }, { Keep_Alive: -1 }]) {
    const response = await fetch(`${origin}/api/generate`, {
      method: "POST",
      headers: { Authorization: "Bearer fixture-token" },
      body: JSON.stringify({ model: "qwen2.5:7b-instruct", ...fields }),
    });
    assert.equal(response.status, 400);
    await response.text();
  }
  assert.equal(upstreamRequests, 0);

  const generate = (signal: AbortSignal, num_ctx = 65536, keep_alive: number | string = "1h15m") => fetch(`${origin}/api/generate`, {
    method: "POST",
    headers: {
      Authorization: "Bearer fixture-token",
      Accept: "application/x-ndjson",
      "CF-Access-Client-Secret": "synthetic-edge-secret",
      "Cf-Access-Jwt-Assertion": "synthetic-edge-assertion",
      Cookie: "fixture=synthetic",
      "X-Ollama-Token": "synthetic-secondary-token",
      "X-Forwarded-For": "192.0.2.25",
    },
    body: JSON.stringify({ model: "qwen2.5:7b-instruct", keep_alive, options: { num_ctx, temperature: 0 } }),
    signal,
  });
  const response = await generate(client.signal, 2048, 0);
  assert.equal(response.status, 200);
  assert(response.body);
  const first = await response.body.getReader().read();
  assert.equal(new TextDecoder().decode(first.value), '{"partial":true}\n');
  const secondClient = new AbortController();
  t.after(() => secondClient.abort());
  const compatible = await fetch(`${origin}/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: "Bearer fixture-token" },
    body: JSON.stringify({
      model: "qwen2.5:7b-instruct", keep_alive: -1, temperature: 0,
      messages: [{ role: "user", content: "READY" }],
    }),
    signal: secondClient.signal,
  });
  assert.equal(compatible.status, 200);
  const refused = await generate(AbortSignal.timeout(1000));
  assert.equal(refused.status, 503);
  assert.equal(upstreamRequests, 2);
  client.abort();

  await Promise.race([
    upstreamClosed,
    delay(1500, undefined, { ref: false }).then(() => assert.fail("Upstream stream stayed open")),
  ]);

  writeFileSync(drainPath, "");
  const readiness = await fetch(`${origin}/admissionz`, { headers: { Authorization: "Bearer fixture-token" } });
  assert.equal(readiness.status, 503);
  assert.deepEqual(await readiness.json(), { draining: true, inFlight: 1, available: false });
  const drainRefused = await generate(AbortSignal.timeout(1000));
  assert.equal(drainRefused.status, 503);
  assert.deepEqual(await drainRefused.json(), { error: "Ollama origin is draining" });
  assert.equal(upstreamRequests, 2);
  unlinkSync(drainPath);

  const retryDeadline = AbortSignal.timeout(1000);
  while (true) {
    const retry = await generate(retryDeadline);
    if (retry.status === 200) {
      const stream = retry.body?.getReader();
      assert(stream);
      assert.equal(new TextDecoder().decode((await stream.read()).value), '{"partial":true}\n');
      await assert.rejects(stream.read(), /terminated/);
      break;
    }
    assert.equal(retry.status, 503);
    await delay(20, undefined, { signal: retryDeadline });
  }
  assert.equal(upstreamRequests, 3);
  secondClient.abort();
  while (true) {
    const status = await admission("fixture-token");
    const body = await status.json();
    if (body.inFlight === 0) {
      assert.equal(status.status, 200);
      assert.equal(body.available, true);
      break;
    }
    await delay(20, undefined, { signal: retryDeadline });
  }
  const active = await generate(AbortSignal.timeout(4_000));
  assert.equal(active.status, 200);
  const streaming = active.body?.getReader();
  assert(streaming);
  let chunks = 0;
  await assert.rejects(async () => {
    while (!(await streaming.read()).done) chunks++;
  }, /terminated/);
  assert.ok(chunks > 3, "The upstream must keep streaming during the deadline test");
  const noHeaders = await generate(AbortSignal.timeout(4_000));
  assert.equal(noHeaders.status, 504);
  assert.deepEqual(await noHeaders.json(), { error: "Upstream Ollama deadline exceeded" });
});

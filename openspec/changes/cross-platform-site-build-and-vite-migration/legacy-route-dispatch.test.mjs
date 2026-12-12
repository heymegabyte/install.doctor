import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./legacy-route-dispatch.mjs";
import docs from "./legacy-live-docs-dispositions.json" with { type: "json" };

const origin = "https://install.doctor";
const assets = { ASSETS: { fetch: request => new Response(new URL(request.url).pathname) } };

test("preserves the canonical redirect and retires exact aliases for GET and HEAD", async () => {
  const retired = ["/vagrant", "/vagrant-windows", "/windows-vagrant"].map(path => ({
    path, proposal: { status: 410 },
  }));
  for (const { path, proposal } of [...docs.dispositions, ...retired]) {
    for (const suffix of ["", "/", "?ref=docs", "/?ref=docs"]) {
      for (const method of ["GET", "HEAD"]) {
        const response = await worker.fetch(new Request(origin + path + suffix, { method }), assets);
        assert.equal(response.status, proposal.status, path + suffix);
        if (proposal.target) {
          assert.equal(response.headers.get("location"),
            proposal.target + (suffix.includes("?") ? "?ref=docs" : ""));
        }
        if (method === "HEAD") assert.equal(await response.text(), "");
      }
    }
  }
});

test("passes through neighboring paths, other methods, and non-apex hosts", async () => {
  const requests = [
    new Request(origin + "/docs/PROMPT/sibling"),
    new Request(origin + "/vagrant-example"),
    new Request(origin + "/start"),
    new Request(origin + "/vagrant", { method: "POST" }),
    new Request("https://app.install.doctor/vagrant"),
  ];
  for (const request of requests) {
    const response = await worker.fetch(request, assets);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), new URL(request.url).pathname);
  }
});

test("serves the directory index at the slashless canonical target", async () => {
  const response = await worker.fetch(new Request(origin + "/docs/prompt"), assets);
  assert.equal(await response.text(), "/docs/prompt/");
});

test("preserves OpenSearch discovery and revalidates release-sensitive assets", async () => {
  const discovery = await worker.fetch(new Request(origin + "/opensearch.xml"), assets);
  assert.equal(discovery.status, 301);
  assert.equal(discovery.headers.get("location"), "/docs/opensearch.xml");

  for (const [path, type] of [
    ["/docs/opensearch.xml", "application/opensearchdescription+xml"],
    ["/manifest.json", "application/manifest+json"],
    ["/sw.js", "text/plain;charset=UTF-8"],
  ]) {
    const response = await worker.fetch(new Request(origin + path), assets);
    assert.equal(response.headers.get("content-type"), type);
    assert.equal(response.headers.get("cache-control"), "max-age=0, must-revalidate");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  }
});

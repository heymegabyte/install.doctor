import docs from "./legacy-live-docs-dispositions.json" with { type: "json" };

const docsRules = new Map(docs.dispositions.map(({ path, proposal }) => [path, proposal]));
const redirectTargets = new Set(docs.dispositions.flatMap(({ proposal }) => proposal.target ? [proposal.target] : []));
const siteRedirects = new Map([["/opensearch.xml", "/docs/opensearch.xml"]]);
const contentTypes = new Map([
  ["/docs/opensearch.xml", "application/opensearchdescription+xml"],
  ["/manifest.json", "application/manifest+json"],
]);
const revalidatePaths = new Set(["/manifest.json", "/sw.js", "/docs/opensearch.xml"]);
const retiredInstallers = new Set(["/vagrant", "/vagrant-windows", "/windows-vagrant"]);

export function resolveLegacyRoute(request) {
  const url = new URL(request.url);
  if (url.hostname !== "install.doctor" || !["GET", "HEAD"].includes(request.method)) return null;

  const path = url.pathname.replace(/\/$/, "");
  const rule = docsRules.get(path);
  const redirect = siteRedirects.get(path) ?? (rule?.status === 301 ? rule.target : null);
  if (redirect) {
    return new Response(null, { status: 301, headers: { location: redirect + url.search } });
  }
  if (rule?.status === 410 || retiredInstallers.has(path)) {
    const message = retiredInstallers.has(path) ?
      "This Vagrant installer has been retired." : "This legacy documentation page has been retired.";
    return new Response(request.method === "HEAD" ? null : message, {
      status: 410,
      headers: { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" },
    });
  }
  return null;
}

export default {
  async fetch(request, env) {
    const legacyResponse = resolveLegacyRoute(request);
    if (legacyResponse) return legacyResponse;

    const url = new URL(request.url);
    const isPublicRead = url.hostname === "install.doctor" && ["GET", "HEAD"].includes(request.method);
    if (!isPublicRead) return env.ASSETS.fetch(request);

    const path = url.pathname;
    if (redirectTargets.has(path)) {
      // Serve the directory index at the documented slashless canonical URL.
      url.pathname += "/";
    }
    const response = await env.ASSETS.fetch(new Request(url, request));
    const headers = new Headers(response.headers);
    headers.set("x-content-type-options", "nosniff");
    headers.set("x-frame-options", "SAMEORIGIN");
    if (response.ok) {
      const contentType = contentTypes.get(path);
      if (contentType) headers.set("content-type", contentType);
      if (revalidatePaths.has(path) || headers.get("content-type")?.startsWith("text/html")) {
        headers.set("cache-control", "max-age=0, must-revalidate");
      }
    }
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};

import docs from "./legacy-live-docs-dispositions.json" with { type: "json" };

const docsRules = new Map(docs.dispositions.map(({ path, proposal }) => [path, proposal]));
const redirectTargets = new Set(docs.dispositions.flatMap(({ proposal }) => proposal.target ? [proposal.target] : []));
const retiredInstallers = new Set(["/vagrant", "/vagrant-windows", "/windows-vagrant"]);

export function resolveLegacyRoute(request) {
  const url = new URL(request.url);
  if (url.hostname !== "install.doctor" || !["GET", "HEAD"].includes(request.method)) return null;

  const path = url.pathname.replace(/\/$/, "");
  const rule = docsRules.get(path);
  if (rule?.status === 301) {
    return new Response(null, { status: 301, headers: { location: rule.target + url.search } });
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
  fetch(request, env) {
    const legacyResponse = resolveLegacyRoute(request);
    if (legacyResponse) return legacyResponse;

    const url = new URL(request.url);
    if (url.hostname === "install.doctor" && ["GET", "HEAD"].includes(request.method) &&
        redirectTargets.has(url.pathname)) {
      // Serve the directory index at the documented slashless canonical URL.
      url.pathname += "/";
      return env.ASSETS.fetch(new Request(url, request));
    }
    return env.ASSETS.fetch(request);
  },
};

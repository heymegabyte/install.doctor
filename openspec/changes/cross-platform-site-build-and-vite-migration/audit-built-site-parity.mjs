import { readFileSync } from "node:fs";

const [originText, hostOverride] = process.argv.slice(2);
const origin = new URL(originText);
if (origin.href !== origin.origin + "/" ||
    (origin.protocol !== "https:" && !(origin.protocol === "http:" && origin.hostname === "127.0.0.1")) ||
    (hostOverride && (origin.hostname !== "127.0.0.1" || hostOverride !== "install.doctor"))) {
  throw new Error("Provide an HTTPS origin or a loopback runtime with the optional Install Doctor host");
}
const headers = hostOverride ? { host: hostOverride } : undefined;
const { revision, routes } = JSON.parse(readFileSync(new URL("./legacy-site-route-baseline.json", import.meta.url)));
const redirects = new Set([301, 302, 303, 307, 308]);

async function inspect(path) {
  let url = new URL(path, origin);
  try {
    for (let hops = 0; hops <= 3; hops++) {
      const response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(8000) });
      const contentType = response.headers.get("content-type")?.split(";")[0];
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!redirects.has(response.status) || !location || hops === 3) {
        return { path, status: response.status, contentType, hops,
          passed: response.status === 200 && contentType === "text/html" };
      }
      url = new URL(location, url);
      if (url.origin !== origin.origin) return { path, status: response.status, passed: false, reason: "external_redirect" };
    }
  } catch {
    return { path, passed: false, reason: "request_failed" };
  }
}
const results = [];
for (let offset = 0; offset < routes.length; offset += 8) {
  results.push(...await Promise.all(routes.slice(offset, offset + 8).map(inspect)));
}
const failures = results.filter(result => !result?.passed);
console.log(JSON.stringify({
  origin: origin.origin, revision, total: results.length, passed: results.length - failures.length, failures,
}, null, 2));
if (failures.length) process.exitCode = 1;

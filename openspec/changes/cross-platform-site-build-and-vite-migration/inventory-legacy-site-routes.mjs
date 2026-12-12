import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const [siteDirectory, revision] = process.argv.slice(2);
if (!siteDirectory || !/^[0-9a-f]{40}$/.test(revision ?? "")) {
  throw new Error("Provide the built site directory and its exact Git revision");
}
const hosting = JSON.parse(readFileSync(join(siteDirectory, "firebase.json"), "utf8")).hosting;
if (hosting?.public !== "www") throw new Error("Unexpected legacy hosting output directory");
const publicRoot = resolve(siteDirectory, hosting.public);
if (!statSync(join(publicRoot, "index.html")).isFile()) throw new Error("Missing built homepage");

function htmlRoutes(directory, prefix = "") {
  const routes = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const route = prefix + "/" + encodeURIComponent(entry.name);
    if (entry.isDirectory()) routes.push(...htmlRoutes(join(directory, entry.name), route));
    if (entry.isFile() && entry.name.endsWith(".html")) {
      routes.push(entry.name === "index.html" ? prefix || "/" : route);
    }
  }
  return routes;
}

const routes = [...new Set(htmlRoutes(publicRoot))].sort();
if (!routes.some(route => route === "/docs" || route.startsWith("/docs/"))) {
  throw new Error("Missing built documentation routes");
}
console.log(JSON.stringify({
  revision,
  routes,
  redirects: hosting.redirects ?? [],
  rewrites: hosting.rewrites ?? [],
  headerPatterns: (hosting.headers ?? []).map(rule => rule.source),
}, null, 2));

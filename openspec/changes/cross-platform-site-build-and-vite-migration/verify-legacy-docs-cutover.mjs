import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
const origin = new URL(process.argv[2] ?? "https://install.doctor");
if (origin.href !== origin.origin + "/" ||
    (origin.protocol !== "https:" && !(origin.protocol === "http:" && origin.hostname === "127.0.0.1"))) {
  throw new Error("Pass an HTTPS origin or a local loopback fixture origin");
}
const file = new URL("./legacy-live-docs-dispositions.json", import.meta.url);
const { dispositions } = JSON.parse(readFileSync(file, "utf8"));
const checks = dispositions.flatMap(({ path, proposal }) => [
  { path, status: proposal.status, target: proposal.target },
  ...(proposal.target ? [{ path: proposal.target, status: 200, contentType: "text/html" }] : []),
]);

async function probe(check) {
  try {
    const { stdout } = await run("curl", ["-q", "--silent", "--show-error", "--max-time", "10",
      "--output", "/dev/null", "--write-out", "%{http_code}\t%{content_type}\t%{redirect_url}",
      new URL(check.path, origin).href], { timeout: 12000, maxBuffer: 16384 });
    const [status, contentType, redirect] = stdout.split("\t");
    const expectedRedirect = check.target ? new URL(check.target, origin).href : "";
    const passed = Number(status) === check.status && redirect === expectedRedirect &&
      (!check.contentType || contentType.split(";")[0].trim() === check.contentType);
    return { path: check.path, expected: check.status, observed: Number(status), passed };
  } catch {
    return { path: check.path, expected: check.status, observed: null, passed: false };
  }
}
const results = [];
for (let offset = 0; offset < checks.length; offset += 4) {
  results.push(...await Promise.all(checks.slice(offset, offset + 4).map(probe)));
}
console.log(JSON.stringify({ origin: origin.origin, checks: results }, null, 2));
if (results.some(result => !result.passed)) process.exitCode = 1;

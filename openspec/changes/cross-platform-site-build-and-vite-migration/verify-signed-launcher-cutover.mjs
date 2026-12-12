import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const endpoints = ["https://install.doctor/start", "https://app.install.doctor/start"];

const results = await Promise.all(endpoints.map(async url => {
  try {
    const { stdout } = await run("curl", [
      "-q", "--silent", "--show-error", "--max-time", "10", "--include",
      "--max-filesize", "262144", url,
    ], { timeout: 12000, maxBuffer: 278528 });
    const split = stdout.search(/\r?\n\r?\n/);
    if (split < 0) throw new Error("Missing response headers");
    const lines = stdout.slice(0, split).split(/\r?\n/);
    const status = Number(lines.shift().split(" ")[1]);
    const headers = new Headers(lines.map(line => {
      const colon = line.indexOf(":");
      return [line.slice(0, colon), line.slice(colon + 1).trim()];
    }));
    const body = stdout.slice(split).replace(/^\r?\n\r?\n/, "");
    const passed = status === 200 && headers.get("content-type")?.split(";")[0] === "text/x-shellscript" &&
      headers.get("cache-control")?.split(",").map(value => value.trim()).includes("no-store") &&
      headers.get("x-content-type-options") === "nosniff" && body.startsWith("#!");
    let releaseError;
    if (status === 503 && headers.get("content-type")?.startsWith("application/json")) {
      const error = JSON.parse(body).error;
      if (["release_channel_unavailable", "release_trust_not_configured"].includes(error)) releaseError = error;
    }
    return { url, status, passed: Boolean(passed), ...(releaseError ? { releaseError } : {}) };
  } catch {
    return { url, passed: false, state: "unverified" };
  }
}));
console.log(JSON.stringify({ ready: results.every(result => result.passed), results }, null, 2));
if (results.some(result => !result.passed)) process.exitCode = 1;

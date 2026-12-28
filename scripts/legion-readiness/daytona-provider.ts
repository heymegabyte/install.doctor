import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  openSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
} from "node:fs";
import { hostname, homedir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const items = ["node_modules", "package-lock.json", "package.json"];
const plugin = "@paperclipai/plugin-daytona";
const prefix = "node_modules/" + plugin;
const home = "/home/ubuntu";
const live = join(home, ".paperclip/plugins");
const root = join(home, ".local/state/emdash-paperclip-daytona");
const spare = join(root, "preflight-1207/nested");
const baseline = [
  "6a973f9c62ab237b2fb78035316cd2d9d92a0d7c5bf77d827a226693e6a6696a",
  "9f81740b183756bcbdc489e4a7105d39392885e070bad0ee43d0af1b13623435",
  "21454b3fdd73ee564a28159d11af0eaaf42f155cae7f115ecc8b7e96faacc8dc",
];
const candidate = [
  "07e5db14c515a0e960d1da5c3e3853e4c630a546ef0b4db668d540c3663cf87e",
  "b535a7c20eecd08b60e2b626955d2aa8f20b51e10b91815f5756504a399c6d3b",
  "aa16e1207897e8dc463705ee18753362a6aecdcc15fbfc14a7371015297a3aa3",
];

interface Entry {
  version?: string;
  integrity?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}
interface Graph {
  [key: string]: Entry;
}
const hash = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const json = (path: string) =>
  JSON.parse(readFileSync(path, "utf8")) as { packages: Graph };

export function digest(directory: string) {
  const h = createHash("sha256");
  assert.equal(realpathSync(directory), directory);
  const visit = (path: string) => {
    const st = lstatSync(path);
    if (
      st.uid !== process.getuid?.() ||
      (!st.isSymbolicLink() && st.mode & 0o022)
    )
      throw Error("unsafe ownership");
    const name = relative(directory, path);
    h.update(JSON.stringify([name, st.mode]));
    if (st.isDirectory()) {
      for (const child of readdirSync(path).sort()) visit(join(path, child));
    } else if (st.isFile() && st.nlink === 1) h.update(hash(path));
    else if (st.isSymbolicLink()) {
      const dest = realpathSync(path);
      if (
        !dest.startsWith(directory + sep) ||
        readlinkSync(path).startsWith("/")
      )
        throw Error("external symlink");
      h.update(JSON.stringify(readlinkSync(path)));
    } else throw Error("unexpected file type");
  };
  visit(directory);
  return h.digest("hex");
}

export function assertNeighbors(before: Graph, after: Graph) {
  const peers = (p: Graph) =>
    Object.fromEntries(
      Object.entries(p[""]?.dependencies ?? {}).filter(([k]) => k !== plugin),
    );
  assert.deepEqual(peers(before), peers(after));
  assert.ok(Object.hasOwn(before, prefix) && Object.hasOwn(after, prefix));
  const reachable = (p: Graph) => {
    const visited = new Set([""]);
    for (const key of visited) {
      const row = p[key];
      if (!row) throw Error("unresolved package");
      for (const name of Object.keys({
        ...row.dependencies,
        ...row.peerDependencies,
        ...row.optionalDependencies,
      })) {
        if (key === "" && name === plugin) continue;
        let parent = key;
        while (parent && !Object.hasOwn(p, parent + "/node_modules/" + name))
          parent = parent
            .split("/node_modules/")
            .slice(0, -1)
            .join("/node_modules/");
        const resolved = (parent ? parent + "/" : "") + "node_modules/" + name;
        if (Object.hasOwn(p, resolved)) visited.add(resolved);
        else if (Object.hasOwn(row.dependencies ?? {}, name))
          throw Error("unresolved runtime dependency");
      }
    }
    return visited;
  };
  const old = reachable(before);
  assert.deepEqual(old, reachable(after));
  for (const path of old) if (path) assert.deepEqual(before[path], after[path]);
  for (const path of Object.keys(after)) {
    if (path && path !== prefix && !path.startsWith(prefix + "/"))
      assert.deepEqual(before[path], after[path]);
  }
  return old;
}

export function planExchange(
  a: string[],
  b: string[],
  here: string[],
  there: string[],
  direction: "apply" | "rollback",
) {
  for (const row of [a, b, here, there]) assert.equal(row.length, items.length);
  return items.filter((_, i) => {
    const old = here[i] === a[i] && there[i] === b[i];
    const next = here[i] === b[i] && there[i] === a[i];
    if (old === next) throw Error("provider content drift");
    return direction === "apply" ? old : next;
  });
}

export function transition(
  paths: string[],
  check: () => void,
  swap: (name: string) => void,
) {
  // Loss of isolation is terminal for this invocation. Keep both versions
  // intact for the next measured, explicitly authorized transition.
  for (const name of paths) {
    check();
    swap(name);
  }
  check();
}

export function requireIdle(line: string) {
  if (line !== "disabled|0|0|0|0|0")
    throw Error("provider must be disabled, fenced and idle");
}

function checkHost() {
  assert.equal(process.platform, "linux");
  assert.equal(process.getuid?.(), 1000);
  assert.equal(hostname(), "legion.megabyte.space");
  assert.equal(homedir(), home);
  const expected = lstatSync(live).dev;
  for (const p of [live, root, spare, join(root, "preflight-1207")]) {
    assert.equal(realpathSync(p), p);
    const st = lstatSync(p);
    assert(
      st.isDirectory() &&
        st.uid === 1000 &&
        (st.mode & 0o777) === 0o700 &&
        st.dev === expected,
    );
  }
  assert.equal(
    execFileSync("/usr/bin/stat", ["-f", "-c", "%T", root], {
      encoding: "utf8",
    }).trim(),
    "zfs",
  );
  const server = JSON.parse(
    readFileSync(
      join(
        home,
        ".paperclip/cli/current/node_modules/@paperclipai/server/package.json",
      ),
      "utf8",
    ),
  ) as Entry;
  assert.equal(server.version, "2026.1207.0");
}

function checkIdle(inspect = false) {
  // Keep the earlier failed, unbound attempt and its reserve quarantined.
  // Any other unresolved creation or active lease stops the transition.
  const sql = [
    "BEGIN READ ONLY;",
    "SET LOCAL statement_timeout='4s';",
    "SELECT status,(SELECT count(*) FROM environment_leases WHERE provider='daytona' AND (status<>'released' OR cleanup_status IS DISTINCT FROM 'success')),",
    "(SELECT count(*) FROM environment_custom_image_setup_sessions WHERE provider='daytona' AND (finished_at IS NULL OR status NOT IN ('failed','cancelled','completed'))),",
    "(SELECT count(*) FROM sandbox_creation_operations WHERE state NOT IN ('resolved','attached') AND NOT (state='needs_reconciliation' AND id='2b3074f5-3dc2-4634-86c4-8b4c8c02c3bf' AND lease_id IS NULL AND metadata->>'creationReconciliationReason' IS NOT DISTINCT FROM 'creation_identity_unavailable')),",
    "(SELECT count(*) FROM agents a JOIN environments e ON e.id=a.default_environment_id WHERE e.config->>'provider'='daytona'),",
    "(SELECT count(*) FROM projects p JOIN environments e ON e.id=p.environment_id WHERE e.config->>'provider'='daytona')",
    "FROM plugins WHERE plugin_key='paperclip.daytona-sandbox-provider' AND package_name='@paperclipai/plugin-daytona' AND package_path IS NULL AND status " +
      (inspect ? "IN ('ready','disabled');" : "='disabled';"),
    "COMMIT;",
  ].join("\n");
  const row = execFileSync(
    "/usr/bin/docker",
    [
      "exec",
      "-i",
      "paperclip-legion-db",
      "psql",
      "-q",
      "-X",
      "-U",
      "postgres",
      "-d",
      "paperclip",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: sql, timeout: 8000, encoding: "utf8" },
  );
  requireIdle(
    inspect ? row.trim().replace(/^ready[|]/, "disabled|") : row.trim(),
  );
}
function measurements(path: string) {
  return items.map((n, i) => {
    const item = join(path, n),
      s = lstatSync(item);
    assert(s.uid === 1000 && s.dev === lstatSync(path).dev);
    if (i === 0) return digest(item);
    assert(s.isFile() && s.nlink === 1 && (s.mode & 0o777) === 0o600);
    return hash(item);
  });
}
function main() {
  const mode = process.argv[2] ?? "check";
  if (!["check", "apply", "rollback"].includes(mode) || process.argv.length > 3)
    throw Error("expected check, apply or rollback");
  process.umask(0o077);
  checkHost();
  const lock = join(root, "provider-switch.sqlite");
  try {
    closeSync(openSync(lock, "wx", 0o600));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  const meta = lstatSync(lock);
  assert(
    meta.isFile() &&
      meta.nlink === 1 &&
      meta.uid === 1000 &&
      (meta.mode & 0o777) === 0o600,
  );
  const mutex = new DatabaseSync(lock, { allowExtension: false });
  try {
    mutex.exec("BEGIN IMMEDIATE");
    const now = measurements(live),
      alt = measurements(spare);
    const direction = mode === "rollback" ? "rollback" : "apply";
    const steps = planExchange(baseline, candidate, now, alt, direction);
    const old = now[1] === baseline[1] ? live : spare;
    const next = old === live ? spare : live;
    const prior = json(join(old, items[1])).packages,
      proposed = json(join(next, items[1])).packages;
    const peers = assertNeighbors(prior, proposed);
    assert.equal(peers.size, 181);
    assert.equal(proposed[prefix].version, "2026.1207.0");
    assert.equal(
      proposed[prefix].integrity,
      "sha512-cpLLVziycIjCVmYzdsBJsy+7S/0CxeFyI+4ALt61C01FOUNGSmLoFgGf9Ft9p1JeUDr02CR8UlJKI1a59VuF9Q==",
    );
    if (mode === "check") checkIdle(true);
    if (mode !== "check" && steps.length) {
      transition(steps, checkIdle, (n) =>
        execFileSync("/usr/bin/mv", [
          "--exchange",
          "--no-copy",
          "-T",
          "--",
          join(live, n),
          join(spare, n),
        ]),
      );
      assert.equal(
        planExchange(
          baseline,
          candidate,
          measurements(live),
          measurements(spare),
          direction,
        ).length,
        0,
      );
    }
    console.log(JSON.stringify({ mode, untouchedGraph: peers.size, steps }));
    mutex.exec("COMMIT");
  } finally {
    mutex.close();
  }
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  main();

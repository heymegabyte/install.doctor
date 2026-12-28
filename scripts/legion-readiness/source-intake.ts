// Operator-only intake for missing local source refs. No checkout, network fetch or push.
import { createInterface } from "node:readline";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  openSync,
  fstatSync,
  writeFileSync,
  unlinkSync,
  readlinkSync,
  readSync,
  closeSync,
  constants,
  statSync,
  lstatSync,
  readFileSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { hostname, homedir } from "node:os";
import { join, basename } from "node:path";
import { pathToFileURL } from "node:url";

export interface Ticket {
  name: string;
  project: string;
  workspace: string;
  head: string;
  tracking: string | null;
  pin: string;
  ref: "main";
  mode: "bundle" | "present";
  size: number;
  sha256: string | null;
}
function requireFact(value: unknown, reason: string): asserts value {
  if (!value) throw new Error("refusal: " + reason);
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const uuid = (s: unknown) =>
  typeof s === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const commit = (s: unknown) =>
  typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
const slug = (s: unknown) =>
  typeof s === "string" &&
  /^[a-z0-9][a-z0-9.-]{0,99}$/.test(s) &&
  !s.includes("..");
export function parseTicket(raw: string): Ticket {
  requireFact(raw.length < 2048, "oversized ticket");
  const x: unknown = JSON.parse(raw);
  requireFact(
    record(x) &&
      Object.keys(x).sort().join(",") ===
        "head,mode,name,pin,project,ref,sha256,size,tracking,workspace",
    "ticket",
  );
  requireFact(
    slug(x.name) &&
      x.ref === "main" &&
      uuid(x.project) &&
      uuid(x.workspace) &&
      commit(x.pin) &&
      commit(x.head) &&
      (x.tracking === null || commit(x.tracking)),
    "target",
  );
  requireFact(
    (x.mode === "bundle" &&
      typeof x.size === "number" &&
      Number.isSafeInteger(x.size) &&
      x.size > 0 &&
      x.size <= 2 ** 31 &&
      typeof x.sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(x.sha256)) ||
      (x.mode === "present" && x.size === 0 && x.sha256 === null),
    "payload",
  );
  return x as unknown as Ticket;
}
export function admit(data: string, receipt: unknown, now: number) {
  const ticket = parseTicket(data);
  requireFact(
    record(receipt) &&
      receipt.tip === ticket.pin &&
      typeof receipt.observedAt === "number" &&
      Number.isSafeInteger(receipt.observedAt) &&
      receipt.observedAt <= now &&
      now - receipt.observedAt <= 300000 &&
      receipt.digest === createHash("sha256").update(data).digest("hex"),
    "source proof",
  );
  return ticket;
}
function hashBundle(file: string) {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  const hash = createHash("sha256"),
    buf = Buffer.alloc(1024 * 1024);
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      hash.update(buf.subarray(0, n));
    }
    return hash.digest("hex");
  } finally {
    closeSync(fd);
  }
}
function plainFile(file: string) {
  const st = lstatSync(file);
  requireFact(
    st.isFile() &&
      st.uid === process.getuid?.() &&
      st.nlink === 1 &&
      (st.mode & 0o022) === 0,
    "file",
  );
  return st;
}
function privateDir(dir: string) {
  const st = lstatSync(dir);
  requireFact(
    st.isDirectory() &&
      st.uid === process.getuid?.() &&
      (st.mode & 0o077) === 0 &&
      realpathSync(dir) === dir,
    "private directory",
  );
}
export async function transfer(
  repo: string,
  dir: string,
  ticket: Ticket,
  apply: boolean,
  allowed: () => void,
  reserve: (write: () => void) => Promise<void>,
) {
  const x = parseTicket(JSON.stringify(ticket));
  const base = join(repo, ".git");
  requireFact(
    basename(repo) === x.name &&
      realpathSync(repo) === repo &&
      realpathSync(base) === base &&
      statSync(base).isDirectory() &&
      statSync(base).uid === process.getuid?.(),
    "repository",
  );
  const lease = join(base, "legion-source-intake.lock");
  let fd: number | undefined;
  if (apply) {
    try {
      fd = openSync(lease, "wx", 0o600);
    } catch {
      throw Error("refusal: reservation busy");
    }
  }
  const ownsLease = () => {
    if (fd === undefined) return;
    const st = lstatSync(lease),
      owned = fstatSync(fd);
    requireFact(
      st.isFile() &&
        st.ino === owned.ino &&
        st.dev === owned.dev &&
        owned.nlink === 1,
      "reservation changed",
    );
  };
  try {
    if (fd !== undefined)
      writeFileSync(
        fd,
        JSON.stringify({
          pid: process.pid,
          pin: x.pin,
          startedAt: new Date().toISOString(),
        }),
      );
    const git = (args: string[], input?: string) =>
      execFileSync("git", ["--no-optional-locks", "-C", repo, ...args], {
        input: input ?? "",
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          PATH: "/usr/bin:/bin:/opt/homebrew/bin",
          HOME: homedir(),
          GIT_NO_LAZY_FETCH: "1",
          GIT_TERMINAL_PROMPT: "0",
          GIT_NO_REPLACE_OBJECTS: "1",
        },
        timeout: args[0] === "update-ref" ? 550 : 90000,
        maxBuffer: 2097152,
      }).trimEnd();
    const ref = "refs/heads/main",
      remote = "refs/remotes/origin/main";
    const value = (name: string) => {
      const row = git([
        "for-each-ref",
        "--format=%(refname) %(objectname) %(symref)",
        name,
      ]);
      if (row) return row;
      // Enumeration hides a dangling symbolic ref. Only the documented
      // missing-ref exit code proves absence, including on packed stores.
      try {
        git(["show-ref", "--exists", name]);
      } catch (error) {
        if (record(error) && error.status === 2) return "";
        throw new Error("refusal: reference lookup");
      }
      throw new Error("refusal: unresolved reference");
    };
    const matchesTracking = () =>
      value(remote) === (x.tracking === null ? "" : remote + " " + x.tracking);
    const readState = () => {
      allowed();
      const url = git(["remote", "get-url", "origin"]);
      requireFact(
        [
          "https://github.com/heymegabyte/" + x.name,
          "git@github.com:heymegabyte/" + x.name,
        ].some((r) => url === r || url === r + ".git"),
        "remote",
      );
      requireFact(
        git(["rev-parse", "--absolute-git-dir"]) === base &&
          git(["rev-parse", "--path-format=absolute", "--git-common-dir"]) === base &&
          git(["rev-parse", "--show-ref-format"]) === "files" &&
          git(["rev-parse", "--is-shallow-repository"]) === "false",
        "git layout",
      );
      requireFact(
        ![
          "info/grafts",
          "index.lock",
          "HEAD.lock",
          "packed-refs.lock",
          "refs/heads/main.lock",
          "MERGE_HEAD",
          "rebase-apply",
          "rebase-merge",
        ].some((p) => existsSync(join(base, p))),
        "busy",
      );
      requireFact(
        readFileSync(join(base, "HEAD"), "utf8").trim() === x.head &&
          git(["rev-parse", "--verify", "HEAD"]) === x.head,
        "HEAD",
      );
      const current = value(ref);
      requireFact(
        current === "" || current === ref + " " + x.pin,
        "existing branch",
      );
      requireFact(matchesTracking(), "tracking drift");
      return current;
    };
    function fingerprint() {
      ownsLease();
      const state = createHash("sha256");
      const index = join(base, "index");
      state.update(existsSync(index) ? hashBundle(index) : "no index");
      state.update(git(["ls-files", "--stage", "-z"]));
      state.update(git(["status", "--porcelain=v1", "-uall", "-z"]));
      const dirty = git([
        "ls-files",
        "--modified",
        "--others",
        "--exclude-standard",
        "--deduplicate",
        "-z",
      ])
        .split("\0")
        .filter(Boolean)
        .sort();
      for (const name of dirty) {
        requireFact(
          !name.startsWith("/") &&
            !name.split("/").includes("..") &&
            !name.includes("\uFFFD"),
          "path",
        );
        const path = join(repo, name);
        state.update(name + "\0");
        const st = lstatSync(path, { throwIfNoEntry: false });
        if (!st) {
          state.update("deleted");
          continue;
        }
        state.update(String(st.mode) + "\0");
        if (st.isSymbolicLink()) {
          state.update(readlinkSync(path));
          continue;
        }
        requireFact(
          st.isFile() && realpathSync(path) === path,
          "unmanaged file",
        );
        state.update(hashBundle(path));
      }
      return state.digest("hex");
    }
    function verifyReachable() {
      requireFact(
        git(["cat-file", "-t", x.pin]) === "commit" &&
          git(["cat-file", "-t", x.pin + "^{tree}"]) === "tree",
        "object types",
      );
      // An existing ref does not prove the presence of its descendants.
      git(["rev-list", "--objects", "--quiet", "--missing=error", x.pin]);
      git([
        "fsck",
        "--connectivity-only",
        "--no-reflogs",
        "--no-dangling",
        "--no-progress",
        x.pin,
      ]);
    }
    if (readState()) {
      verifyReachable();
      return "already-present";
    }
    const before = fingerprint();
    if (x.mode === "bundle") {
      const pack = join(dir, "source.bundle");
      requireFact(
        plainFile(pack).size === x.size && hashBundle(pack) === x.sha256,
        "bundle digest",
      );
      requireFact(
        git(["bundle", "list-heads", pack]) === x.pin + " " + ref,
        "bundle head",
      );
      git(["bundle", "verify", pack]);
      if (apply)
        git(["-c", "transfer.fsckObjects=true", "bundle", "unbundle", pack]);
    }
    if (x.mode === "present" || apply) verifyReachable();
    if (!apply) return "ready";
    requireFact(!readState() && fingerprint() === before, "drift");
    let written = false;
    await reserve(() => {
      requireFact(!written, "duplicate write");
      ownsLease();
      const refCheckStart = performance.now();
      // With the files backend a symbolic ref is always loose. Keep slow
      // Git enumeration outside the short-lived database reservation.
      requireFact(
        !lstatSync(join(base, ref), { throwIfNoEntry: false }),
        "local reference changed",
      );
      const tracking = join(base, remote);
      const loose = lstatSync(tracking, { throwIfNoEntry: false });
      if (loose)
        requireFact(
          loose.isFile() && loose.size < 128 && x.tracking !== null &&
            readFileSync(tracking, "utf8").trim() === x.tracking,
          "tracking reference changed",
        );
      requireFact(
        readFileSync(join(base, "HEAD"), "utf8").trim() === x.head,
        "HEAD changed",
      );
      requireFact(performance.now() - refCheckStart < 250, "slow reference check");
      git(
        ["update-ref", "--stdin"],
        [
          "start",
          "option no-deref",
          "create " + ref + " " + x.pin,
          "verify HEAD " + x.head,
          "verify " + remote + " " + (x.tracking ?? "0".repeat(40)),
          "prepare",
          "commit",
          "",
        ].join("\n"),
      );
      written = true;
    });
    requireFact(written, "no reservation");
    requireFact(
      git(["show-ref", "--verify", "--hash", ref]) === x.pin &&
        readFileSync(join(base, "HEAD"), "utf8").trim() === x.head &&
        fingerprint() === before,
      "postflight",
    );
    return "created";
  } finally {
    if (fd !== undefined) {
      try {
        ownsLease();
        unlinkSync(lease);
      } finally {
        closeSync(fd);
      }
    }
  }
}
function projectQuery(t: Ticket, company: string, repo: string) {
  // psql quotes the workspace and project identifiers as SQL literals.
  requireFact(uuid(company), "company");
  // One relation per authority set. Use precisely the same sets for eligibility,
  // owner checks and reservations, including runs referenced only by the issue.
  // Close both directions at the ownership boundary. Every accepted issue and
  // execution workspace must be in its project seed. Any foreign neighbor
  // rejects admission, so we never have to follow a foreign graph recursively.
  const scope = `WITH project_sources AS MATERIALIZED (
        SELECT id, company_id FROM project_workspaces WHERE project_id=:'project'
      ), root_workspaces AS MATERIALIZED (
        SELECT id, source_issue_id, derived_from_execution_workspace_id FROM execution_workspaces
         WHERE project_id=:'project' OR project_workspace_id IN (SELECT id FROM project_sources)
      ), project_issues AS MATERIALIZED (
        SELECT id, project_id, company_id, execution_run_id, checkout_run_id, execution_workspace_id,
               project_workspace_id, claim_lease_expires_at
          FROM issues WHERE project_id=:'project' OR project_workspace_id IN (SELECT id FROM project_sources)
            OR execution_workspace_id IN (SELECT id FROM root_workspaces)
            OR id IN (SELECT source_issue_id FROM root_workspaces)
      ), claimed AS MATERIALIZED (
        SELECT execution_run_id AS id FROM project_issues WHERE execution_run_id IS NOT NULL
        UNION SELECT checkout_run_id FROM project_issues WHERE checkout_run_id IS NOT NULL
      ), source_runs AS MATERIALIZED (
        SELECT id FROM heartbeat_runs WHERE issue_id IN (SELECT id FROM project_issues)
        UNION SELECT id FROM claimed
      ), workspaces AS MATERIALIZED (
        SELECT id FROM execution_workspaces
         WHERE id IN (SELECT id FROM root_workspaces)
            OR derived_from_execution_workspace_id IN (SELECT id FROM root_workspaces)
            OR id IN (SELECT derived_from_execution_workspace_id FROM root_workspaces)
            OR source_issue_id IN (SELECT id FROM project_issues)
            OR id IN (SELECT execution_workspace_id FROM project_issues)
      ), leases AS MATERIALIZED (
        SELECT id FROM execution_workspace_runtime_leases
         WHERE execution_workspace_id IN (SELECT id FROM workspaces)
            OR owner_issue_id IN (SELECT id FROM project_issues)
            OR owner_run_id IN (SELECT id FROM source_runs)
      ), operations AS MATERIALIZED (
        SELECT id FROM workspace_operations
         WHERE execution_workspace_id IN (SELECT id FROM workspaces)
            OR issue_id IN (SELECT id FROM project_issues)
            OR heartbeat_run_id IN (SELECT id FROM source_runs)
      )`;
  const predicate = `${scope}
    SELECT count(*) FROM project_workspaces w
      JOIN projects p ON p.id=w.project_id
      JOIN companies c ON c.id=p.company_id
     WHERE c.id=:'company' AND w.company_id=c.id AND p.id=:'project' AND w.id=:'workspace'
       AND w.is_primary AND w.source_type='git_repo' AND w.cwd=:'root'
       AND w.repo_ref='main' AND w.default_ref='main'
       AND p.status='in_progress' AND p.paused_at IS NULL AND p.archived_at IS NULL
       AND c.status='active' AND c.paused_at IS NULL
       AND w.repo_url IN (:'https',:'https'||'.git',:'ssh',:'ssh'||'.git')
       AND NOT EXISTS (SELECT 1 FROM project_sources WHERE company_id IS DISTINCT FROM c.id)
       AND NOT EXISTS (SELECT 1 FROM project_issues
                       WHERE company_id IS DISTINCT FROM c.id OR project_id IS DISTINCT FROM p.id
                          OR (project_workspace_id IS NOT NULL AND project_workspace_id NOT IN (SELECT id FROM project_sources))
                          OR claim_lease_expires_at>now())
       AND NOT EXISTS (SELECT 1 FROM issues WHERE id NOT IN (SELECT id FROM project_issues)
                       AND (checkout_run_id IN (SELECT id FROM source_runs)
                         OR execution_run_id IN (SELECT id FROM source_runs)))
       AND NOT EXISTS (SELECT 1 FROM execution_workspaces WHERE id IN (SELECT id FROM workspaces)
                       AND (company_id IS DISTINCT FROM c.id OR project_id IS DISTINCT FROM p.id
                         OR (project_workspace_id IS NOT NULL AND project_workspace_id NOT IN (SELECT id FROM project_sources))))
       AND NOT EXISTS (SELECT 1 FROM source_runs s LEFT JOIN heartbeat_runs r ON s.id=r.id
                       WHERE r.company_id IS DISTINCT FROM c.id OR r.status='running'
                         OR (r.issue_id IS NOT NULL AND r.issue_id NOT IN (SELECT id FROM project_issues))
                         OR (r.status='queued' AND (r.id IN (SELECT id FROM claimed)
                            OR r.started_at IS NOT NULL OR r.created_at>=now()-interval '30 minutes')))
       AND NOT EXISTS (SELECT 1 FROM execution_workspace_runtime_leases WHERE id IN (SELECT id FROM leases)
                       AND (company_id IS DISTINCT FROM c.id OR expires_at>now()
                         OR (execution_workspace_id IS NOT NULL AND execution_workspace_id NOT IN (SELECT id FROM workspaces))
                         OR (owner_issue_id IS NOT NULL AND owner_issue_id NOT IN (SELECT id FROM project_issues))
                         OR (owner_run_id IS NOT NULL AND owner_run_id NOT IN (SELECT id FROM source_runs))))
       AND NOT EXISTS (SELECT 1 FROM workspace_operations WHERE id IN (SELECT id FROM operations)
                       AND (company_id IS DISTINCT FROM c.id OR status='running'
                         OR (execution_workspace_id IS NOT NULL AND execution_workspace_id NOT IN (SELECT id FROM workspaces))
                         OR (issue_id IS NOT NULL AND issue_id NOT IN (SELECT id FROM project_issues))
                         OR (heartbeat_run_id IS NOT NULL AND heartbeat_run_id NOT IN (SELECT id FROM source_runs))))`;
  const args = [
    "exec",
    "-i",
    "paperclip-legion-db",
    "psql",
    "-XqAt",
    "-U",
    "postgres",
    "-d",
    "paperclip",
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    "company=" + company,
    "-v",
    "project=" + t.project,
    "-v",
    "workspace=" + t.workspace,
    "-v",
    "root=" + repo,
    "-v",
    "https=https://github.com/heymegabyte/" + t.name,
    "-v",
    "ssh=git@github.com:heymegabyte/" + t.name,
  ];
  return { args, predicate, scope };
}
function projectOpen(t: Ticket, company: string, repo: string) {
  const { args, predicate } = projectQuery(t, company, repo);
  const statement =
    "begin read only;set local statement_timeout='3s';" +
    predicate +
    ";commit;";
  const result = execFileSync("/usr/bin/docker", args, {
    input: statement,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 7000,
  });
  requireFact(result.trim() === "1", "project not eligible");
}
export async function withControllerReservation(
  t: Ticket,
  company: string,
  repo: string,
  refresh: () => void,
  write: () => void,
) {
  // Same rows as lockIssueExecutionClaim in the installed Paperclip heartbeat queue.
  // No bundle import, hashing, credential resolution or remote Git I/O under this lock.
  const { args, predicate, scope } = projectQuery(t, company, repo);
  const session = spawn("/usr/bin/docker", args, {
    stdio: ["pipe", "pipe", "ignore"],
    timeout: 6000,
  });
  const stopped = new Promise<number | null>((resolve) => {
    session.once("error", () => resolve(null));
    session.once("close", (code) => resolve(code));
  });
  session.stdin.on("error", () => {});
  const rows = createInterface({ input: session.stdout, crlfDelay: Infinity })[
    Symbol.asyncIterator
  ]();
  async function next() {
    const line = await rows.next();
    requireFact(!line.done, "controller conflict or missing gate");
    return line.value;
  }
  const deadline = Date.now() + 4900;
  try {
    session.stdin.write(`BEGIN;
      SET LOCAL transaction_timeout='2500ms';
      SET LOCAL lock_timeout='100ms';
      SET LOCAL statement_timeout='650ms';
      SET LOCAL idle_in_transaction_session_timeout='1200ms';
      SELECT count(*) FROM (SELECT id FROM companies WHERE id=:'company' FOR SHARE NOWAIT) AS pass;
      SELECT count(*) FROM (SELECT id FROM projects WHERE id=:'project' AND company_id=:'company' FOR UPDATE NOWAIT) AS pass;
      SELECT count(*) FILTER (WHERE id=:'workspace') FROM (SELECT id FROM project_workspaces WHERE project_id=:'project' ORDER BY id FOR UPDATE NOWAIT) AS pass;
      ${scope} SELECT count(*) FROM (SELECT id FROM issues WHERE id IN (SELECT id FROM project_issues) ORDER BY id FOR UPDATE NOWAIT) AS pass;
      ${scope} SELECT count(*) FROM (SELECT id FROM execution_workspaces WHERE id IN (SELECT id FROM workspaces) ORDER BY id FOR UPDATE NOWAIT) AS pass;
      ${scope} SELECT count(*) FROM (SELECT id FROM heartbeat_runs WHERE id IN (SELECT id FROM source_runs) ORDER BY id FOR UPDATE NOWAIT) AS pass;
      ${scope} SELECT count(*) FROM (SELECT id FROM execution_workspace_runtime_leases WHERE id IN (SELECT id FROM leases) ORDER BY id FOR UPDATE NOWAIT) AS pass;
      ${scope} SELECT count(*) FROM (SELECT id FROM workspace_operations WHERE id IN (SELECT id FROM operations) ORDER BY id FOR UPDATE NOWAIT) AS pass;
      SELECT (extract(epoch FROM (clock_timestamp()-transaction_timestamp()))*1000)::int,
          (${predicate});
      `);
    for (let i = 0; i < 3; i++)
      requireFact((await next()) === "1", "controller scope");
    for (let i = 0; i < 5; i++)
      requireFact(/^[0-9]+$/.test(await next()), "workspace claim");
    const result = await next();
    requireFact(
      /^[0-9]+\|1$/.test(result) && Number(result.split("|")[0]) < 1200,
      "project not eligible",
    );
    // Prove the same transaction is still open before the bounded local Git call.
    const mark = Date.now();
    session.stdin.write(
      "SELECT (extract(epoch FROM (clock_timestamp()-transaction_timestamp()))*1000)::int;\n",
    );
    const elapsed = await next();
    requireFact(
      /^\d+$/.test(elapsed) &&
        Number(elapsed) < 1450 &&
        Date.now() - mark < 150 &&
        Date.now() < deadline,
      "expired controller lease",
    );
    refresh();
    write();
    session.stdin.write(
      "SELECT (extract(epoch FROM (clock_timestamp()-transaction_timestamp()))*1000)::int;\n",
    );
    requireFact(/^\d+$/.test(await next()), "inspect commit after lease loss");
  } finally {
    session.stdin.end("ROLLBACK;\n");
    await stopped;
  }
}

async function main() {
  const [mode, stage, name, ...extra] = process.argv.slice(2);
  requireFact(
    (mode === "--check" || mode === "--apply") &&
      /^sources\.[a-zA-Z0-9]{8}$/.test(stage || "") &&
      slug(name) &&
      extra.length === 0,
    "arguments",
  );
  requireFact(
    hostname().split(".")[0] === "legion" &&
      process.getuid?.() === 1000 &&
      homedir() === "/home/ubuntu",
    "host",
  );
  const base = join(homedir(), ".local/share/paperclip-cutover", stage),
    dir = join(base, name);
  privateDir(base);
  privateDir(dir);
  const file = join(dir, "ticket.json");
  requireFact(plainFile(file).size < 2048, "ticket length");
  const data = readFileSync(file, "utf8");
  const receipt: unknown = JSON.parse(readFileSync(0, "utf8"));
  const ticket = admit(data, receipt, Date.now());
  requireFact(ticket.name === name, "wrong project");
  const repo = join(homedir(), "ai/repos", name);
  const company = "72408921-0094-4ffb-b4f4-f24db9026191";
  const fresh = () => {
    admit(data, receipt, Date.now());
  };
  const result = await transfer(
    repo,
    dir,
    ticket,
    mode === "--apply",
    () => {
      projectOpen(ticket, company, repo);
      fresh();
    },
    (write) => withControllerReservation(ticket, company, repo, fresh, write),
  );
  console.log(JSON.stringify({ name, pin: ticket.pin, result }));
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (err) {
    const message =
      err instanceof Error && err.message.startsWith("refusal: ")
        ? err.message
        : "precondition or readback failed";
    console.error(JSON.stringify({ result: "stopped", reason: message }));
    process.exitCode = 1;
  }
}

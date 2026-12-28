import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
  mkdirSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  admit,
  transfer as guardedTransfer,
  parseTicket,
} from "./source-intake.ts";
import type { Ticket } from "./source-intake.ts";

function transfer(
  repo: string,
  dir: string,
  ticket: Ticket,
  apply: boolean,
  allowed: () => void,
  reserve: (write: () => void) => Promise<void> = async (write) => write(),
) {
  return guardedTransfer(repo, dir, ticket, apply, allowed, reserve);
}
function fixture(t: import("node:test").TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "legion-source-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, "source"),
    dest = join(root, "example.app"),
    dir = join(root, "private");
  for (const path of [source, dest, dir]) mkdirSync(path, { mode: 0o700 });
  const call = (path: string, ...args: string[]) =>
    execFileSync("git", ["-C", path, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const git = (...args: string[]) => call(dest, ...args);
  const src = (...args: string[]) => call(source, ...args);
  src("init", "--quiet", "-b", "main");
  function add(body: string) {
    writeFileSync(join(source, "index.md"), body);
    src("add", "index.md");
    src(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@local.invalid",
      "-c",
      "commit.gpgSign=false",
      "commit",
      "--quiet",
      "-m",
      body,
    );
    return src("rev-parse", "HEAD");
  }
  const head = add("first");
  git("init", "--quiet", "-b", "scratch");
  git("fetch", "--no-tags", source, "main");
  git("switch", "--detach", head);
  git(
    "remote",
    "add",
    "origin",
    "https://github.com/heymegabyte/example.app.git",
  );
  git("update-ref", "refs/remotes/origin/main", head);
  const pin = add("second");
  const bundle = join(dir, "source.bundle");
  src("bundle", "create", bundle, "refs/heads/main", "^" + head);
  const bytes = readFileSync(bundle);
  const ticket: Ticket = {
    name: "example.app",
    project: "00000000-0000-0000-0000-000000000001",
    workspace: "00000000-0000-0000-0000-000000000002",
    pin,
    head,
    tracking: head,
    mode: "bundle",
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    ref: "main",
  };
  return { root, dir, dest, bundle, git, src, ticket };
}

test("the intake admits a recent independently observed tip only", async (t) => {
  const { ticket } = fixture(t);
  const now = Date.now();
  const data = JSON.stringify(ticket);
  const proof = {
    observedAt: now - 1000,
    digest: createHash("sha256").update(data).digest("hex"),
    tip: ticket.pin,
  };
  assert.deepEqual(parseTicket(data), ticket);
  admit(data, proof, now);
  for (const bad of [
    { observedAt: now + 500 },
    { observedAt: now - 300001 },
    { observedAt: "now" },
    { digest: "x" },
    { tip: ticket.head },
  ]) {
    assert.throws(() => admit(data, { ...proof, ...bad }, now));
  }
  for (const extra of [
    { name: "../other" },
    { name: "-test" },
    { ref: "other" },
    { mode: "present" },
    { size: -1 },
    { sha256: null },
    { pin: "HEAD" },
    { tracking: "other" },
    { project: "not-id" },
    { raw: "extra" },
  ]) {
    assert.throws(() => parseTicket(JSON.stringify({ ...ticket, ...extra })));
  }
});
test("real bundle with a prerequisite adds a missing branch and preserves a dirty worktree", async (t) => {
  const { dir, dest, git, ticket } = fixture(t);
  const file = join(dest, "index.md");
  writeFileSync(file, "unpublished");
  let calls = 0;
  const before = git("status", "--porcelain");
  assert.equal(
    await transfer(dest, dir, ticket, false, () => {
      calls++;
    }),
    "ready",
  );
  assert.throws(() => git("rev-parse", "--verify", "main"));
  assert.equal(
    await transfer(dest, dir, ticket, true, () => {
      calls++;
    }),
    "created",
  );
  assert.equal(git("rev-parse", "main"), ticket.pin);
  assert.equal(git("rev-parse", "origin/main"), ticket.head);
  assert.equal(git("rev-parse", "HEAD"), ticket.head);
  assert.equal(git("status", "--porcelain"), before);
  assert.equal(readFileSync(file, "utf8"), "unpublished");
  assert.equal(
    await transfer(dest, dir, ticket, true, () => {
      calls++;
    }),
    "already-present",
  );
  assert.ok(calls >= 3);
});
test("existing objects allow create-only recovery", async (t) => {
  const { dir, dest, ticket, git } = fixture(t);
  const local = {
    ...ticket,
    pin: ticket.head,
    mode: "present" as const,
    sha256: null,
    size: 0,
  };
  assert.equal(await transfer(dest, dir, local, true, () => {}), "created");
  assert.equal(git("rev-parse", "main"), ticket.head);
});
for (const condition of [
  "wrong-origin",
  "changed-head",
  "ref-exists",
  "competing-ref",
  "stale-tracking",
  "changed-bundle",
  "foreign-link",
  "protected",
  "index-lock",
  "attached",
  "project-paused",
]) {
  test("refuse " + condition, async (t) => {
    const { dir, dest, bundle, git, ticket } = fixture(t);
    if (condition === "wrong-origin")
      git("remote", "set-url", "origin", "https://example.invalid/other.git");
    if (condition === "changed-head") ticket.head = ticket.pin;
    if (condition === "stale-tracking") ticket.tracking = null;
    if (condition === "ref-exists")
      git("update-ref", "refs/heads/main", ticket.head);
    if (condition === "changed-bundle") writeFileSync(bundle, "damaged");
    if (condition === "foreign-link") {
      rmSync(bundle);
      symlinkSync(join(dest, "index.md"), bundle);
    }
    if (condition === "index-lock")
      writeFileSync(join(dest, ".git/index.lock"), "held");
    if (condition === "attached") git("switch", "-c", "owned");
    let calls = 0;
    await assert.rejects(() =>
      transfer(dest, dir, ticket, true, () => {
        calls++;
        if (condition === "project-paused" && calls === 2) throw Error("held");
        if (condition === "competing-ref" && calls === 2)
          git("update-ref", "refs/heads/main", ticket.head);
        if (condition === "protected") throw Error("held");
      }),
    );
    if (["ref-exists", "competing-ref"].includes(condition))
      assert.equal(git("rev-parse", "main"), ticket.head);
    else assert.throws(() => git("rev-parse", "--verify", "main"));
  });
}

test("same-status modifications are rejected without losing the new content", async (t) => {
  const { dest, dir, git, ticket } = fixture(t);
  const file = join(dest, "index.md");
  writeFileSync(file, "draft-a");
  const before = git("status", "--porcelain");
  let calls = 0;
  await assert.rejects(() =>
    transfer(dest, dir, ticket, true, () => {
      if (++calls === 2) writeFileSync(file, "draft-b");
    }),
  );
  assert.equal(git("status", "--porcelain"), before);
  assert.equal(readFileSync(file, "utf8"), "draft-b");
  assert.throws(() => git("rev-parse", "--verify", "main"));
});
test("a same-status staged edit changes the index fingerprint", async (t) => {
  const { dest, dir, git, ticket } = fixture(t);
  const file = join(dest, "index.md");
  writeFileSync(file, "a");
  git("add", "index.md");
  let calls = 0;
  await assert.rejects(() =>
    transfer(dest, dir, ticket, true, () => {
      if (++calls === 2) {
        writeFileSync(file, "b");
        git("add", "index.md");
      }
    }),
  );
  assert.equal(git("show", ":index.md"), "b");
  assert.throws(() => git("rev-parse", "--verify", "main"));
});
test("another importer cannot enter the reservation until release", async (t) => {
  const { dest, dir, ticket, git } = fixture(t);
  assert.equal(
    await transfer(
      dest,
      dir,
      ticket,
      true,
      () => {},
      async (write) => {
        await assert.rejects(
          transfer(dest, dir, ticket, true, () => {}),
          /reservation/,
        );
        write();
      },
    ),
    "created",
  );
  assert.equal(git("rev-parse", "main"), ticket.pin);
  assert.equal(
    await transfer(dest, dir, ticket, true, () => {}),
    "already-present",
  );
});
test("a pause observed after final hashing prevents branch creation", async (t) => {
  const { dest, dir, ticket, git } = fixture(t);
  let leases = 0;
  await assert.rejects(
    async () =>
      transfer(
        dest,
        dir,
        ticket,
        true,
        () => {},
        async () => {
          leases++;
          throw Error("controller pause");
        },
      ),
    /controller pause/,
  );
  assert.equal(leases, 1);
  assert.throws(() => git("rev-parse", "--verify", "main"));
});
test("the controller reservation surrounds the create-only transaction", async (t) => {
  const { dest, dir, ticket, git } = fixture(t);
  let entered = false;
  assert.equal(
    await transfer(
      dest,
      dir,
      ticket,
      true,
      () => {},
      async (write) => {
        assert.throws(() => git("rev-parse", "--verify", "main"));
        entered = true;
        write();
        assert.equal(git("rev-parse", "main"), ticket.pin);
      },
    ),
    "created",
  );
  assert.equal(entered, true);
});

for (const kind of ["tree", "blob"] as const) {
  for (const existing of [false, true]) {
    test(`rejects missing ${kind} under a reachable pin, existing branch ${existing}`, async (t) => {
      const { root, dir, dest, git, src, ticket } = fixture(t);
      const source = join(root, "source");
      mkdirSync(join(source, "nested"));
      writeFileSync(join(source, "nested", "payload"), "different payload");
      src("add", "nested");
      src(
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@local.invalid",
        "-c",
        "commit.gpgSign=false",
        "commit",
        "-qm",
        "nested fixture",
      );
      for (const oid of src(
        "rev-list",
        "--objects",
        "--no-object-names",
        "HEAD",
        "^" + ticket.head,
      ).split("\n")) {
        const type = src("cat-file", "-t", oid);
        const raw = execFileSync("git", ["-C", source, "cat-file", type, oid]);
        const stored = execFileSync(
          "git",
          ["-C", dest, "hash-object", "-t", type, "-w", "--stdin"],
          { input: raw, encoding: "utf8" },
        );
        assert.equal(stored.trim(), oid);
      }
      const pin = src("rev-parse", "HEAD");
      git("update-ref", "refs/remotes/origin/main", pin);
      if (existing) git("update-ref", "refs/heads/main", pin);
      const missing = git(
        "rev-parse",
        pin + (kind === "tree" ? ":nested" : ":nested/payload"),
      );
      rmSync(
        join(dest, ".git", "objects", missing.slice(0, 2), missing.slice(2)),
      );
      const x: Ticket = {
        ...ticket,
        mode: "present",
        pin,
        tracking: pin,
        size: 0,
        sha256: null,
      };
      let called = false;
      await assert.rejects(
        transfer(
          dest,
          dir,
          x,
          true,
          () => {},
          async (write) => {
            called = true;
            write();
          },
        ),
      );
      assert.equal(called, false);
      assert.equal(git("rev-parse", "HEAD"), ticket.head);
      if (existing) assert.equal(git("rev-parse", "main"), pin);
      else assert.throws(() => git("rev-parse", "--verify", "main"));
    });
  }
}

test("an unrelated main tag cannot change postflight branch verification", async (t) => {
  const { dir, dest, git, ticket } = fixture(t);
  git("update-ref", "refs/tags/main", ticket.head);
  assert.equal(await transfer(dest, dir, ticket, true, () => {}), "created");
  assert.equal(
    git("show-ref", "--verify", "--hash", "refs/heads/main"),
    ticket.pin,
  );
  assert.equal(
    git("show-ref", "--verify", "--hash", "refs/tags/main"),
    ticket.head,
  );
});

for (const ref of ["refs/heads/main", "refs/remotes/origin/main"]) {
  for (const late of [false, true]) {
    test(`preserves a dangling symbolic ${ref} when introduced ${late ? "during admission" : "before preflight"}`, async (t) => {
      const { dest, dir, ticket, git } = fixture(t);
      const target = "refs/heads/missing-target";
      if (ref.startsWith("refs/remotes/")) {
        git("update-ref", "-d", ref);
        ticket.tracking = null;
      }
      const introduce = () => git("symbolic-ref", ref, target);
      if (!late) introduce();
      await assert.rejects(
        transfer(dest, dir, ticket, true, () => {}, async (write) => {
          if (late) introduce();
          write();
        }),
        /reference|symbolic/,
      );
      assert.equal(git("symbolic-ref", "--no-recurse", ref), target);
      assert.throws(() => git("show-ref", "--exists", target));
      if (ref.startsWith("refs/remotes/"))
        assert.throws(() => git("show-ref", "--exists", "refs/heads/main"));
    });
  }
}

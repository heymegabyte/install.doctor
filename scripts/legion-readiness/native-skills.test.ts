import { spawnSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  existsSync,
  lstatSync,
  chmodSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, type TestContext } from "node:test";
import {
  manage,
  plan,
  pins,
  releaseId,
  guidePins,
  guideId,
} from "./native-skills.ts";

function fixture(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "skill-work-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const { release, links, root, receipt } = plan(home);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  for (const { parent } of links)
    mkdirSync(parent, { recursive: true, mode: 0o700 });
  const expected = { ...pins };
  for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
    const path = join(release, key);
    mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(path, key, { mode: 0o600 });
    expected[key] = createHash("sha256").update(key).digest("hex");
  }
  const operate = (mode: "apply" | "verify" | "rollback" | "check") =>
    manage(home, mode, expected);
  return { home, root, release, links, expected, receipt, operate };
}

test("operates only on the three pinned, explicitly named targets", (t) => {
  const s = fixture(t);
  assert.match(releaseId, /^[a-f0-9]{64}$/);
  assert.equal(s.links.length, 3);
  assert.deepEqual(
    s.links.map((e) => e.slot.slice(s.home.length + 1)),
    [
      ".agents/skills/theme-tools",
      ".claude/skills/theme-tools",
      ".config/opencode/skills/openspec-apply-change",
    ],
  );
  assert.equal(Object.keys(pins).length, 3);
  assert.throws(() => manage(s.home, "apply"), /digest/);
  assert.equal(existsSync(s.receipt), false);
});

test("fresh activation, a repeat, verification and explicit reversal preserve unrelated guides", (t) => {
  const s = fixture(t);
  const unrelated = join(s.links[0]!.parent, "unrelated");
  mkdirSync(unrelated);
  assert.equal(s.operate("check").registered, 0);
  assert.throws(() => s.operate("verify"));
  assert.equal(s.operate("apply").changed, 3);
  const first = s.links.map(({ slot }) => lstatSync(slot).ino);
  assert.equal(s.operate("apply").changed, 0);
  assert.deepEqual(
    first,
    s.links.map(({ slot }) => lstatSync(slot).ino),
  );
  assert.equal(s.operate("verify").registered, 3);
  assert.equal(s.operate("rollback").changed, 3);
  assert.equal(s.operate("rollback").changed, 0);
  assert.ok(existsSync(unrelated));
  assert.ok(existsSync(s.release));
  assert.ok(!existsSync(s.receipt));
});

test("recovery can complete or reverse an interrupted release", (t) => {
  const s = fixture(t);
  s.operate("apply");
  unlinkSync(s.links[2]!.slot);
  assert.throws(() => s.operate("verify"));
  assert.equal(s.operate("apply").changed, 1);
  unlinkSync(s.links[1]!.slot);
  assert.equal(s.operate("rollback").changed, 2);
});

test("an unmanaged link, including one pointing to the intended release, prevents adoption", (t) => {
  const s = fixture(t);
  const last = s.links[2]!;
  symlinkSync(last.target, last.slot);
  assert.throws(() => s.operate("apply"));
  assert.throws(() => s.operate("rollback"));
  assert.equal(readlinkSync(last.slot), last.target);
  assert.ok(!existsSync(s.links[0]!.slot));
  assert.ok(!existsSync(s.receipt));
});

test("link drift and a changed receipt fail before the first deletion", (t) => {
  const s = fixture(t);
  s.operate("apply");
  const last = s.links[2]!;
  unlinkSync(last.slot);
  symlinkSync(s.home, last.slot);
  assert.throws(() => s.operate("rollback"));
  assert.ok(existsSync(s.links[0]!.slot));
  unlinkSync(last.slot);
  writeFileSync(s.receipt, "invalid");
  assert.throws(() => s.operate("rollback"));
  assert.ok(existsSync(s.links[0]!.slot));
});

test("refuse missing, changed, redirected or extra release files", (t) => {
  const s = fixture(t);
  const f = join(s.release, "theme-tools", "SKILL.md");
  const extra = join(s.release, "other");
  writeFileSync(extra, "data");
  assert.throws(() => s.operate("apply"));
  unlinkSync(extra);
  writeFileSync(f, "different");
  assert.throws(() => s.operate("apply"));
  unlinkSync(f);
  assert.throws(() => s.operate("apply"));
  symlinkSync("build-site.mjs", f);
  assert.throws(() => s.operate("apply"));
  assert.ok(!existsSync(s.receipt));
});

test("an insecure root or redirected profile directory fails closed", (t) => {
  const s = fixture(t);
  chmodSync(s.root, 0o755);
  assert.throws(() => s.operate("check"));
  chmodSync(s.root, 0o700);
  const dir = s.links[2]!.parent;
  rmSync(dir, { recursive: true });
  symlinkSync(s.home, dir);
  assert.throws(() => s.operate("apply"));
  assert.ok(!existsSync(s.links[0]!.slot));
});

test(
  "Linux operations refuse an overlapping publisher",
  { skip: process.platform !== "linux" },
  (t) => {
    const s = fixture(t);
    const probe =
      "import {manage} from " +
      JSON.stringify(new URL("./native-skills.ts", import.meta.url).href) +
      "; try{manage(process.argv[1],'apply');process.exit(3)}catch(error){if(!/Installer busy/.test(String(error)))process.exit(2)}";
    const result = spawnSync(
      "/usr/bin/flock",
      [
        "-x",
        s.root,
        process.execPath,
        "--input-type=module",
        "-e",
        probe,
        s.home,
      ],
      { timeout: 12000 },
    );
    assert.equal(result.status, 0);
    assert.equal(existsSync(s.receipt), false);
    assert.equal(s.operate("apply").changed, 3);
  },
);

function interruptReceipt(
  s: ReturnType<typeof fixture>,
  when: "writing" | "linked",
) {
  const child = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const write=fs.writeFileSync, link=fs.linkSync;
    const [home,expected,when]=process.argv.slice(1);
    fs.writeFileSync = function(fd,text,...args){
      if(when==="writing" && typeof fd==="number" && typeof text==="string" && text.includes("releaseId")){
        write(fd,text.slice(0,19),...args);
        process.exit(86);
      }
      return write(fd,text,...args);
    };
    fs.linkSync=function(temp,dest){
      link(temp,dest);
      if(when==="linked"&&dest.endsWith(".receipt"))process.exit(87);
    };
    syncBuiltinESMExports();
    const {manage}=await import(${JSON.stringify(new URL("./native-skills.ts", import.meta.url).href)});
    manage(home,"apply",JSON.parse(expected));
  `;
  const out = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      child,
      s.home,
      JSON.stringify(s.expected),
      when,
    ],
    { timeout: 15000 },
  );
  assert.equal(out.status, when === "writing" ? 86 : 87);
}

test("an interrupted receipt write never leaves a partial live record", (t) => {
  const s = fixture(t);
  interruptReceipt(s, "writing");
  assert.equal(existsSync(s.receipt), false);
  assert.equal(s.operate("apply").changed, 3);
  assert.equal(s.operate("verify").registered, 3);
  assert.equal(s.operate("rollback").changed, 3);
});

test("an interruption after publishing the record supports resumption and rollback", (t) => {
  const s = fixture(t);
  interruptReceipt(s, "linked");
  assert.equal(lstatSync(s.receipt).nlink, 2);
  assert.equal(s.operate("apply").changed, 3);
  assert.equal(lstatSync(s.receipt).nlink, 1);
  assert.equal(s.operate("rollback").changed, 3);
  interruptReceipt(s, "linked");
  assert.equal(s.operate("rollback").changed, 0);
  assert.ok(!existsSync(s.receipt));
});

test("a second receipt link outside staging never authorizes deletion", (t) => {
  const s = fixture(t);
  s.operate("apply");
  linkSync(s.receipt, join(s.home, "other"));
  assert.throws(() => s.operate("rollback"));
  assert.ok(existsSync(s.links[0]!.slot));
});

function guideFixture(t: TestContext) {
  const base = fixture(t);
  const { links, receipt, release } = plan(base.home, "guides");
  const expected = { ...guidePins };
  for (const key of Object.keys(expected) as (keyof typeof expected)[]) {
    const file = join(release, key);
    mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
    writeFileSync(file, key, { mode: 0o600 });
    expected[key] = createHash("sha256").update(key).digest("hex");
  }
  const run = (mode: "check" | "verify" | "apply" | "rollback") =>
    manage(base.home, mode, expected, "guides");
  return { base, links, receipt, release, expected, run };
}

test("legacy pin and receipt remain independent of the six guide registrations", (t) => {
  const s = guideFixture(t);
  assert.equal(
    releaseId,
    "c51ec8770d881e0c5603f15d5a67338baf06dcda385e612a63c66092eb710278",
  );
  assert.equal(
    guideId,
    createHash("sha256").update(JSON.stringify(guidePins)).digest("hex"),
  );
  assert.notEqual(s.receipt, s.base.receipt);
  assert.notEqual(guideId, releaseId);
  assert.deepEqual(Object.keys(guidePins), [
    "json-render-core/SKILL.md",
    "json-render-react/SKILL.md",
    "openspec-verify-change/SKILL.md",
  ]);
  assert.deepEqual(
    s.links.map((e) => e.slot.slice(s.base.home.length + 1)).sort(),
    [".agents", ".claude"].flatMap((p) =>
      ["json-render-core", "json-render-react", "openspec-verify-change"].map(
        (n) => p + "/skills/" + n,
      ),
    ),
  );
  assert.equal(new Set(s.links.map((l) => l.target)).size, 3);
  assert.equal(s.base.operate("apply").changed, 3);
  assert.equal(s.run("check").registered, 0);
  assert.throws(
    () => manage(s.base.home, "apply", undefined, "guides"),
    /digest/,
  );
  assert.deepEqual(s.run("apply"), { registered: 6, changed: 6 });
  assert.equal(s.run("apply").changed, 0);
  assert.equal(s.run("verify").registered, 6);
  assert.equal(s.base.operate("verify").registered, 3);
  unlinkSync(s.links[4]!.slot);
  assert.throws(() => s.run("verify"));
  assert.equal(s.run("apply").changed, 1);
  assert.equal(s.run("rollback").changed, 6);
  assert.equal(s.run("rollback").changed, 0);
  assert.equal(s.base.operate("verify").registered, 3);
  assert.ok(existsSync(s.release));
  assert.ok(!existsSync(s.receipt));
});

test("a conflicting skill, including a dangling link in another client, prevents activation", (t) => {
  const s = guideFixture(t);
  for (const client of [
    ".codex",
    ".config/opencode",
    ".gemini",
    ".gemini/config",
    ".gemini/antigravity-cli",
  ]) {
    const parent = join(s.base.home, client, "skills");
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const slot = join(parent, "json-render-core");
    symlinkSync(join(s.base.home, "missing"), slot);
    assert.throws(() => s.run("apply"), /[Cc]onflict/);
    assert.ok(!existsSync(s.receipt));
    assert.ok(!existsSync(s.links[0]!.slot));
    unlinkSync(slot);
  }
  symlinkSync(s.links[5]!.target, s.links[5]!.slot);
  assert.throws(() => s.run("apply"), /Unmanaged/);
  assert.throws(() => s.run("rollback"), /Unmanaged/);
  assert.ok(!existsSync(s.receipt));
});

test("cross-release aliases never authorize recovery, while same-release recovery succeeds", (t) => {
  const s = guideFixture(t);
  s.run("apply");
  const id = "01234567-89ab-4cde-8fab-0123456789ab.pending";
  const wrong = join(s.base.root, ".theme-apply-" + id);
  linkSync(s.receipt, wrong);
  assert.throws(() => s.run("rollback"), /unrelated/);
  assert.ok(existsSync(s.links[0]!.slot));
  unlinkSync(wrong);
  const matching = join(s.base.root, ".guides-" + id);
  linkSync(s.receipt, matching);
  assert.equal(s.run("apply").changed, 0);
  assert.ok(!existsSync(matching));
  assert.equal(s.run("verify").registered, 6);
});

test("rollback leaves a new external installation intact and refuses damaged payloads", (t) => {
  const s = guideFixture(t);
  s.run("apply");
  const foreign = join(
    s.base.home,
    ".config/opencode/skills/openspec-verify-change",
  );
  mkdirSync(foreign);
  assert.throws(() => s.run("verify"), /conflict/i);
  assert.equal(s.run("rollback").changed, 6);
  assert.ok(existsSync(foreign));
  rmSync(foreign, { recursive: true });
  writeFileSync(join(s.release, "json-render-core", ".extra"), "unreviewed");
  assert.throws(() => s.run("apply"), /inventory/);
  assert.ok(!existsSync(s.receipt));
});

test("the CLI accepts a single explicit selector and refuses arbitrary extra values", () => {
  const cli = fileURLToPath(new URL("./native-skills.ts", import.meta.url));
  for (const [args, expected] of [
    [["id"], releaseId],
    [["id", "guides"], guideId],
    [["id", "theme"], null],
    [["id", "guides", "extra"], null],
  ] as const) {
    const r = spawnSync(process.execPath, [cli, ...args], {
      encoding: "utf8",
      timeout: 6000,
    });
    assert.ifError(r.error);
    if (expected === null) {
      assert.notEqual(r.status, 0);
      assert.equal(r.stdout, "");
    } else {
      assert.equal(r.status, 0);
      assert.equal(r.stdout.trim(), expected);
    }
  }
});

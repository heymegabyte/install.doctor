import assert from "node:assert/strict";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  assertNeighbors,
  digest,
  planExchange,
  requireIdle,
  transition,
} from "./daytona-provider.ts";

const controls = ["node_modules", "package-lock.json", "package.json"];
const original = ["A", "B", "C"];
const upgrade = ["a", "b", "c"];
test("a full or partial exchange is reversible and idempotent in both directions", () => {
  for (let mask = 0; mask < 8; mask++) {
    const live = original.map((n, i) => (mask & (1 << i) ? upgrade[i] : n));
    const spare = upgrade.map((n, i) => (mask & (1 << i) ? original[i] : n));
    const apply = planExchange(original, upgrade, live, spare, "apply");
    const undo = planExchange(original, upgrade, live, spare, "rollback");
    assert.deepEqual(
      apply,
      controls.filter((_, i) => !(mask & (1 << i))),
    );
    assert.deepEqual(
      undo,
      controls.filter((_, i) => mask & (1 << i)),
    );
  }
});
test("unknown or missing originals and ambient drift are never accepted", () => {
  assert.throws(() =>
    planExchange(original, upgrade, original, original, "apply"),
  );
  assert.throws(() =>
    planExchange(original, upgrade, ["A", "B"], upgrade, "apply"),
  );
  assert.throws(() =>
    planExchange(original, upgrade, ["A", "X", "C"], upgrade, "rollback"),
  );
  assert.throws(() =>
    planExchange(original, upgrade, original, ["a", "b", "x"], "rollback"),
  );
});
test("a transition stops immediately on loss of isolation, including during recovery", () => {
  const calls: string[] = [];
  let checks = 0;
  assert.throws(
    () =>
      transition(
        controls,
        () => {
          if (++checks === 3) throw Error("live job");
        },
        (file) => {
          calls.push(file);
        },
      ),
    /live job/,
  );
  assert.deepEqual(calls, [controls[0], controls[1]]);
  const interrupted = ["a", "b", "C"];
  const backup = ["A", "B", "c"];
  const recovery = planExchange(
    original,
    upgrade,
    interrupted,
    backup,
    "rollback",
  );
  assert.throws(
    () =>
      transition(
        recovery,
        () => {
          throw Error("isolation lost");
        },
        (file) => {
          calls.push(file);
        },
      ),
    /isolation lost/,
  );
  assert.deepEqual(calls, [controls[0], controls[1]]);
  transition(
    recovery,
    () => {
      ++checks;
    },
    (file) => {
      calls.push(file);
    },
  );
  assert.equal(checks, 6);
  assert.deepEqual(calls.slice(2), [controls[0], controls[1]]);
});
test("provider state, work, sessions, new unreconciled attempts or empty output block installation", () => {
  requireIdle("disabled|0|0|0|0|0");
  for (const row of [
    "",
    "ready|0|0|0|0|0",
    "disabled|0|0|0|0|0\nready",
    "disabled|0|0|0|0|1",
    "disabled|1|0|0|0|0",
    "disabled|0|1|0|0|0",
    "disabled|0|0|1|0|0",
    "disabled|0|0|0|1|0",
  ]) {
    assert.throws(() => requireIdle(row));
  }
});
test("digest detects file changes and rejects external symlinks", (t) => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), "daytona-lock-")));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  writeFileSync(join(path, "a"), "hello");
  const hash = digest(path);
  assert.equal(digest(path), hash);
  writeFileSync(join(path, "a"), "other");
  assert.notEqual(digest(path), hash);
  symlinkSync("/etc/hosts", join(path, "escape"));
  assert.throws(() => digest(path), /symlink/);
});
test("the same project lock must still resolve other plugins and their nested dependencies", () => {
  const plugin = "node_modules/@paperclipai/plugin-daytona";
  const old = {
    "": { dependencies: { "@paperclipai/plugin-daytona": "1", other: "1" } },
    [plugin]: { version: "1" },
    "node_modules/other": { version: "1", dependencies: { lib: "2" } },
    "node_modules/lib": { version: "2", integrity: "confirmed" },
  };
  const next = { ...old, [plugin]: { version: "2" } };
  assertNeighbors(old, next);
  assert.throws(() =>
    assertNeighbors(old, {
      ...next,
      "node_modules/lib": { version: "2", integrity: "drift" },
    }),
  );
  assert.throws(() =>
    assertNeighbors(old, {
      ...next,
      "node_modules/other/node_modules/lib": { version: "1" },
    }),
  );
  assert.throws(() =>
    assertNeighbors(old, { ...next, "": { dependencies: { other: "2" } } }),
  );
});

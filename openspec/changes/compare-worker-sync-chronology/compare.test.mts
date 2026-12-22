import test from "node:test";
import assert from "node:assert/strict";
import { compareWorkerSync } from "../../../scripts/compare-worker-sync.mts";

const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const reviewed = {
  organizationId: id(1),
  projectId: id(2),
  environmentId: id(3),
  folderId: id(4),
  connectionId: id(5),
  syncId: id(6),
  worker: "fixture-worker",
};
const observedAt = "2026-12-22T02:55:00.000Z";
const now = Date.parse(observedAt);
const success = "2026-12-14T00:39:44.264Z";
const before = "2026-12-14T00:39:44.263Z";
const after = "2026-12-14T00:39:44.265Z";
const historical = { state: "verified", lastSyncedAt: success };
function sample() {
  return {
    observedAt,
    source: { scope: { ...reviewed }, latestChangeAt: before, completeThrough: observedAt },
    sync: {
      scope: { ...reviewed },
      ...historical,
      syncStatus: "succeeded",
      lastSyncResult: "succeeded",
      lastSyncJobId: "job-12",
    },
    audit: {
      scope: { ...reviewed },
      completeThrough: observedAt,
      event: "secret-sync-sync-secrets",
      destination: "cloudflare-workers",
      jobId: "job-12",
      jobRanAt: success,
      status: "succeeded",
    },
  };
}
function refuse(evidence: unknown, plan: unknown = reviewed, time = now) {
  assert.equal(compareWorkerSync(plan, evidence, time), "unverified");
}
test("a historical success alone cannot date the source", () => {
  refuse(historical);
  refuse({ ...sample(), sync: historical });
});
test("one historical job can lag one edit and follow another", () => {
  const data = sample();
  assert.equal(compareWorkerSync(reviewed, data, now), "success_after_change");
  data.source.latestChangeAt = after;
  assert.equal(compareWorkerSync(reviewed, data, now), "source_newer");
  data.source.latestChangeAt = success;
  refuse(data);
});
test("observation lifetime includes exactly one minute and excludes future observations", () => {
  assert.equal(compareWorkerSync(reviewed, sample(), now + 60000), "success_after_change");
  for (const value of [now - 1, now + 60001, NaN, Infinity, now + 0.5]) refuse(sample(), reviewed, value);
});
for (const key of ["audit", "source", "sync"] as const) {
  test(key + " must bind every reviewed field independently", () => {
    for (const field of Object.keys(reviewed)) {
      const data = sample();
      Object.assign(data[key].scope, { [field]: field === "worker" ? "other-worker" : id(8) });
      refuse(data);
    }
  });
}
test("even matching malformed identities fail", () => {
  for (const patch of [
    { syncId: id(3) },
    { projectId: "" },
    { organizationId: id(1) + "\n" },
    { worker: "../other" },
    { worker: "x".repeat(97) },
    { worker: 9 },
  ]) {
    const plan = { ...reviewed, ...patch };
    const data = sample();
    for (const key of ["source", "sync", "audit"] as const) Object.assign(data[key].scope, patch);
    refuse(data, plan);
  }
});
test("latest attempt statuses take priority over a prior success", () => {
  for (const status of ["failed", "pending", "running", "Succeeded", null, 0]) {
    const data = sample();
    refuse({ ...data, sync: { ...data.sync, syncStatus: status } });
    refuse({ ...data, sync: { ...data.sync, lastSyncResult: status } });
    refuse({ ...data, audit: { ...data.audit, status } });
  }
});
test("match the audited event and job, never just the date", () => {
  for (const patch of [
    { event: "secret-sync-import-secrets" },
    { destination: "other" },
    { jobId: "JOB-12" },
    { jobRanAt: after },
    { completeThrough: before },
  ]) {
    const data = sample();
    Object.assign(data.audit, patch);
    refuse(data);
  }
  const data = sample();
  data.sync.state = "unverified";
  refuse(data);
  const gap = sample();
  gap.source.completeThrough = before;
  refuse(gap);
  for (const value of ["", " ", "job 1", "x".repeat(257), "job\n", 12, null]) {
    const invalid = sample();
    Object.assign(invalid.sync, { lastSyncJobId: value });
    Object.assign(invalid.audit, { jobId: value });
    refuse(invalid);
  }
});
test("reject invalid or future source and execution times even in agreement", () => {
  for (const time of [
    "2026-02-30T00:00:00.000Z",
    "2026-12-14T00:39:44Z",
    "2026-12-14T00:39:44.264+00:00",
    "2026-12-22T02:55:00.001Z",
    "0",
    null,
    now,
  ]) {
    const first = sample();
    Object.assign(first.source, { latestChangeAt: time });
    refuse(first);
    const second = sample();
    Object.assign(second.sync, { lastSyncedAt: time });
    Object.assign(second.audit, { jobRanAt: time });
    refuse(second);
  }
});
test("exact plain records, no accessors, raw payloads or inferred missing fields", () => {
  for (const invalid of [null, [], 0, {}, false, "private_marker"]) {
    refuse(invalid);
    refuse(sample(), invalid);
  }
  const data = sample();
  for (const target of [
    data,
    data.sync,
    data.source,
    data.audit,
    data.sync.scope,
    data.source.scope,
    data.audit.scope,
  ]) {
    for (const key of Object.keys(target)) {
      const descriptor = Object.getOwnPropertyDescriptor(target, key)!;
      Reflect.deleteProperty(target, key);
      refuse(data);
      Object.defineProperty(target, key, descriptor);
    }
    Object.assign(target, { private_marker: "sensitive" });
    refuse(data);
    Reflect.deleteProperty(target, "private_marker");
  }
  let called = false;
  Object.defineProperty(data, "source", {
    get() {
      called = true;
      throw Error("private_marker");
    },
  });
  refuse(data);
  assert.equal(called, false);
  refuse(Object.create(sample()));
  refuse(Object.defineProperty(sample(), Symbol("private"), { value: true }));
});

test("a plan without audit access, missing source history or a newer running attempt cannot verify", () => {
  const data = sample();
  refuse({ ...data, audit: null });
  refuse({ ...data, source: null });
  refuse({ ...data, source: { ...data.source, latestChangeAt: null } });
  refuse({ ...data, sync: { ...data.sync, syncStatus: "running", lastSyncResult: "succeeded" } });
});

test("neither provider history nor its cutoff can be ambiguous", () => {
  const d = sample();
  d.source.latestChangeAt = observedAt;
  refuse(d);
  const tied = sample();
  tied.audit.jobRanAt = tied.sync.lastSyncedAt = observedAt;
  refuse(tied);
  const old = sample();
  old.source.latestChangeAt = "0000-01-01T00:00:00.000Z";
  refuse(old);
  refuse({ ...sample(), observedAt: "2026-02-30T00:00:00.000Z" });
});

test("do not evaluate caller traps or treat inherited or hidden fields as evidence", () => {
  let hit = false;
  const proxy = new Proxy(sample(), {
    ownKeys(target) {
      hit = true;
      return Reflect.ownKeys(target);
    },
  });
  refuse(proxy);
  assert.equal(hit, false);
  refuse(Object.setPrototypeOf(sample(), { extra: true }));
  refuse(Object.defineProperty(sample(), "observedAt", { enumerable: false }));
  const data = sample();
  Reflect.deleteProperty(data.source, "completeThrough");
  Object.assign(data.source, { updatedAt: observedAt });
  refuse(data);
});

test("a nonempty job identifier must be a bounded, exact text match", () => {
  const data = sample();
  data.audit.jobId = data.sync.lastSyncJobId = "a".repeat(256);
  assert.equal(compareWorkerSync(reviewed, data, now), "success_after_change");
  data.audit.jobId = data.sync.lastSyncJobId = "a".repeat(257);
  refuse(data);
  data.audit.jobId = data.sync.lastSyncJobId = "a\u0000b";
  refuse(data);
});

import { isProxy } from "node:util/types";

// Offline chronology only. A completed job need not have served the source revision.
const ids = ["organizationId", "projectId", "environmentId", "folderId", "connectionId", "syncId"];
const fields = [...ids, "worker"];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const label = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;

function record(input: unknown, names: readonly string[]): Record<string, unknown> {
  if (
    isProxy(input) ||
    input === null ||
    typeof input !== "object" ||
    Object.getPrototypeOf(input) !== Object.prototype ||
    Reflect.ownKeys(input).length !== names.length
  )
    throw Error("Invalid record");
  const copy: Record<string, unknown> = {};
  for (const name of names) {
    const field = Object.getOwnPropertyDescriptor(input, name);
    if (!field?.enumerable || !Object.hasOwn(field, "value")) throw Error("Missing field");
    copy[name] = field.value;
  }
  return copy;
}

function instant(value: unknown): number {
  if (typeof value !== "string" || value.length !== 24) throw Error("Invalid instant");
  const time = Date.parse(value);
  if (!(time > 0) || new Date(time).toISOString() !== value) throw Error("Noncanonical instant");
  return time;
}

export function compareWorkerSync(
  reviewed: unknown,
  evidence: unknown,
  nowMs: number,
): "unverified" | "source_newer" | "success_after_change" {
  try {
    const plan = record(reviewed, fields);
    const keys = ids.map((id) => plan[id]);
    if (
      !keys.every((key) => typeof key === "string" && uuid.test(key)) ||
      new Set(keys).size !== ids.length ||
      typeof plan.worker !== "string" ||
      !label.test(plan.worker)
    )
      return "unverified";

    const input = record(evidence, ["observedAt", "source", "sync", "audit"]);
    const observed = instant(input.observedAt);
    if (!Number.isSafeInteger(nowMs) || observed > nowMs || nowMs - observed > 60000) return "unverified";
    const source = record(input.source, ["scope", "latestChangeAt", "completeThrough"]);
    const sync = record(input.sync, [
      "scope",
      "state",
      "syncStatus",
      "lastSyncResult",
      "lastSyncJobId",
      "lastSyncedAt",
    ]);
    const audit = record(input.audit, [
      "scope",
      "completeThrough",
      "event",
      "destination",
      "jobId",
      "jobRanAt",
      "status",
    ]);
    for (const item of [source, sync, audit]) {
      const scope = record(item.scope, fields);
      if (!fields.every((field) => scope[field] === plan[field])) return "unverified";
    }

    if (
      source.completeThrough !== input.observedAt ||
      audit.completeThrough !== input.observedAt ||
      sync.state !== "verified" ||
      sync.syncStatus !== "succeeded" ||
      sync.lastSyncResult !== "succeeded" ||
      audit.event !== "secret-sync-sync-secrets" ||
      audit.destination !== "cloudflare-workers" ||
      audit.status !== "succeeded" ||
      typeof audit.jobId !== "string" ||
      !/^[!-~]{1,256}$/.test(audit.jobId) ||
      audit.jobId !== sync.lastSyncJobId ||
      audit.jobRanAt !== sync.lastSyncedAt
    )
      return "unverified";

    const changed = instant(source.latestChangeAt);
    const completed = instant(sync.lastSyncedAt);
    if (changed >= observed || completed >= observed || changed === completed) return "unverified";
    return changed > completed ? "source_newer" : "success_after_change";
  } catch {
    return "unverified";
  }
}

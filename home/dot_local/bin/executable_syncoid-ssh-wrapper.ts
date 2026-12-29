#!/usr/bin/env -S node --experimental-strip-types
/**
 * Restricted Forced-Command Adapter for Read-Only Syncoid Source Access.
 *
 * Parses SSH_ORIGINAL_COMMAND using POSIX shell quoting rules, rejects shell
 * expansion, redirections, paths, and write subcommands, and executes allowlisted
 * ZFS reads and streams for the dataset pinned by the forced-command entry.
 * A resume token must resolve to a snapshot and base in that same dataset.
 */

import { execFileSync, spawn } from "node:child_process";

const READ_ONLY_ZFS = new Set(["get", "holds", "list", "send"]);
const ALLOWLISTED_FILTERS = new Set(["lzop", "mbuffer", "pv", "zstd"]);
const FORBIDDEN_TOKENS = new Set([";", "&&", "||", ">", ">>", "<", "<<", "&"]);

function rejectCommand(reason: string): never {
  process.stderr.write(`ERROR: ${reason}\n`);
  process.exit(1);
}

function splitPosixQuotes(raw: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inToken = false;
  let quoteMode: "none" | "single" | "double" = "none";

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? "";
    if (quoteMode === "single") {
      if (ch === "'") {
        quoteMode = "none";
      } else {
        current += ch;
      }
      continue;
    }
    if (quoteMode === "double") {
      if (ch === '"') {
        quoteMode = "none";
      } else if (ch === "\\") {
        const next = raw[i + 1];
        if (next === undefined) {
          rejectCommand("invalid shell quoting");
        }
        if (next === '"' || next === "\\" || next === "$" || next === "`") {
          current += next;
          i += 1;
        } else {
          current += ch;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'") {
      quoteMode = "single";
      inToken = true;
    } else if (ch === '"') {
      quoteMode = "double";
      inToken = true;
    } else if (ch === "\\") {
      const next = raw[i + 1];
      if (next === undefined) {
        rejectCommand("invalid shell quoting");
      }
      current += next;
      inToken = true;
      i += 1;
    } else if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = "";
        inToken = false;
      }
    } else {
      current += ch;
      inToken = true;
    }
  }

  if (quoteMode !== "none") {
    rejectCommand("invalid shell quoting");
  }
  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

function validateFilter(executable: string, args: readonly string[]): void {
  const options = args.join(" ");
  const allowed = executable === "lzop" ? options === "" || options === "-c"
    : executable === "zstd" ? /^-(3|19)$/.test(options)
    : executable === "mbuffer" ? options === "-q -s 128k -m 16M"
    : /^-p -t -e -r -b -s [0-9]{1,16}$/.test(options);
  if (!allowed) rejectCommand("filter options are outside the streaming profile");
}

function inspectZfs(executable: string, args: readonly string[]): string {
  try {
    return execFileSync(executable, args, {
      encoding: "utf8",
      timeout: 3_000,
      maxBuffer: 64 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH ?? "/usr/sbin:/usr/bin:/sbin:/bin", LC_ALL: "C" },
    });
  } catch {
    rejectCommand("could not validate the resume token");
  }
}

function validateResume(token: string, dataset: string): void {
  if (!/^[0-9]+-[a-f0-9]+-[a-f0-9]+-[a-f0-9]+$/.test(token)) {
    rejectCommand("invalid resume token");
  }
  const details = inspectZfs("zstream", ["token", token]);
  const names = [...details.matchAll(/^\s*toname: '([^']+)'$/gm)];
  const targets = [...details.matchAll(/^\s*toguid: ([0-9]{1,20})$/gm)];
  const bases = [...details.matchAll(/^\s*fromguid: ([0-9]{1,20})$/gm)];
  const snapshot = names[0]?.[1] ?? "";
  const targetGuid = targets[0]?.[1] ?? "";
  const baseGuid = bases[0]?.[1] ?? "0";
  if (names.length !== 1 || targets.length !== 1 || bases.length > 1 ||
      !snapshot.startsWith(dataset + "@") || !/^[A-Za-z0-9_.:-]+$/.test(snapshot.slice(dataset.length + 1))) {
    rejectCommand("resume target is outside the pinned source");
  }
  const target = inspectZfs("zfs", ["get", "-Hp", "-o", "property,value", "guid,createtxg", snapshot]);
  const targetTxg = /^guid\t([0-9]{1,20})\ncreatetxg\t([0-9]{1,20})\n?$/.exec(target);
  if (!targetTxg || targetTxg[1] !== targetGuid) rejectCommand("resume target identity or order could not be verified");
  if (baseGuid === "0") return;
  const entries = inspectZfs("zfs", ["list", "-Hp", "-d", "1", "-o", "name,guid,createtxg", "-t", "snapshot,bookmark", dataset]);
  const matches = entries.trim().split("\n").map(entry => entry.split("\t")).filter(([name, guid]) => {
    return guid === baseGuid && name && (name.startsWith(dataset + "@") || name.startsWith(dataset + "#"));
  });
  if (matches.length === 0) rejectCommand("resume base is outside the pinned source");
  const baseOrder = matches[0]?.[2] ?? "";
  if (!/^[0-9]{1,20}$/.test(baseOrder) || matches.some(row => row.length !== 3 || row[2] !== baseOrder) ||
      BigInt(baseOrder) >= BigInt(targetTxg[2] ?? "")) {
    rejectCommand("resume target is not provably newer than the pinned base");
  }
}

function validateSegment(args: readonly string[], position: number, total: number, dataset: string): void {
  if (args.length === 0) {
    rejectCommand("empty pipeline segment");
  }
  const executable = args[0] ?? "";
  if (executable.includes("/")) {
    rejectCommand("executable paths are not allowed");
  }
  if (executable === "zfs") {
    const subcommand = args[1] ?? "";
    if (position !== 0 || args.length < 2 || !READ_ONLY_ZFS.has(subcommand)) {
      rejectCommand("unauthorized zfs operation");
    }
    if (
      subcommand === "send" &&
      args.slice(2).some((arg) => arg.startsWith("--output") || arg === "-o" || arg === "--raw")
    ) {
      rejectCommand("output and raw-file options are not allowed");
    }
    const rest = args.slice(2);
    const resume = rest.indexOf("-t");
    if (subcommand === "send" && resume >= 0 && resume === rest.length - 2 &&
        rest.slice(0, resume).every((flag) => /^-[nvpPeV]+$/.test(flag))) {
      validateResume(rest[resume + 1] ?? "", dataset);
      return;
    }
    const resource = rest.at(-1) ?? "";
    const flags = rest.slice(0, -1).join(" ");
    const namedSnapshot = (operand: string) =>
      operand.startsWith(dataset + "@") &&
      /^[A-Za-z0-9_.:-]+$/.test(operand.slice(dataset.length + 1));
    const snapshotOrBookmark = (operand: string) =>
      namedSnapshot(operand) ||
      (operand.startsWith(dataset + "#") && /^[A-Za-z0-9_.:-]+$/.test(operand.slice(dataset.length + 1)));

    let allowed = false;
    if (subcommand === "list") {
      allowed = resource === dataset && flags === "-H -o name";
    } else if (subcommand === "get") {
      allowed = resource === dataset &&
        /^(?:-H (?:type|recordsize|syncoid:sync|-p used)|-Hpd 1 (?:type,guid,creation|-t (?:snapshot|bookmark) guid,creation))$/.test(flags);
    } else if (subcommand === "holds") {
      allowed = namedSnapshot(resource) && (flags === "" || flags === "-H");
    } else {
      const incremental = rest.indexOf("-i") === -1 ? rest.indexOf("-I") : rest.indexOf("-i");
      const sendFlags = rest.slice(0, incremental >= 0 ? incremental : -1);
      allowed = namedSnapshot(resource) && sendFlags.every((flag) => /^-[nvpPceL]+$/.test(flag)) &&
        (incremental < 0 || incremental === rest.length - 3 && snapshotOrBookmark(rest[incremental + 1] ?? ""));
    }
    if (!allowed || (total !== 1 && subcommand !== "send")) {
      rejectCommand("zfs command is outside the pinned dataset streaming profile");
    }
    return;
  }
  if (ALLOWLISTED_FILTERS.has(executable)) {
    if (position === 0) {
      rejectCommand("filters require an allowlisted producer");
    }
    validateFilter(executable, args.slice(1));
    return;
  }
  if (executable === "command" && total === 1 && args.length === 3 && args[1] === "-v") {
    const target = args[2] ?? "";
    if (!ALLOWLISTED_FILTERS.has(target) && target !== "zfs") {
      rejectCommand("command lookup is outside the allowlist");
    }
    return;
  }
  rejectCommand("executable is outside the allowlist");
}

function parseForcedCommand(command: string, dataset: string): string[][] {
  if (
    !command ||
    command.length > 16_384 ||
    command.includes("\n") ||
    command.includes("\r") ||
    command.includes("\0")
  ) {
    rejectCommand("missing or malformed forced command");
  }
  const tokens = splitPosixQuotes(command);
  if (
    tokens.some(
      (tok) =>
        FORBIDDEN_TOKENS.has(tok) ||
        tok.includes(";") ||
        tok.includes("&&") ||
        tok.includes("||") ||
        tok.includes(">") ||
        tok.includes("<") ||
        tok.includes("$") ||
        tok.includes("`"),
    )
  ) {
    rejectCommand("shell expansion and redirection are not allowed");
  }

  const segments: string[][] = [[]];
  for (const token of tokens) {
    if (token === "|") {
      segments.push([]);
    } else {
      segments[segments.length - 1]?.push(token);
    }
  }
  for (let i = 0; i < segments.length; i += 1) {
    validateSegment(segments[i] ?? [], i, segments.length, dataset);
  }
  return segments;
}

async function executePipeline(segments: readonly (readonly string[])[]): Promise<number> {
  const env = {
    PATH: process.env.PATH ?? "/usr/sbin:/usr/bin:/sbin:/bin",
    LANG: "C",
  };
  const procs = segments.map((seg, idx) =>
    spawn(seg[0] ?? "", seg.slice(1), {
      env,
      stdio: [
        idx === 0 ? "inherit" : "pipe",
        idx === segments.length - 1 ? "inherit" : "pipe",
        "inherit",
      ],
    }),
  );

  for (let i = 0; i < procs.length - 1; i += 1) {
    const current = procs[i];
    const next = procs[i + 1];
    if (current?.stdout && next?.stdin) {
      current.stdout.pipe(next.stdin);
    }
  }

  const exitCodes = await Promise.all(
    procs.map(
      (proc) =>
        new Promise<number>((resolve) => {
          proc.on("close", (code) => resolve(code ?? 1));
          proc.on("error", () => resolve(1));
        }),
    ),
  );
  return exitCodes.find((code) => code !== 0) ?? 0;
}

const dataset = process.argv[2];
if (process.argv.length !== 3 || !dataset || !/^[A-Za-z][A-Za-z0-9_.:-]*(?:\/[A-Za-z0-9_.:-]+)+$/.test(dataset) ||
    dataset.split("/").some((part) => part === "." || part === "..")) {
  rejectCommand("a trusted source dataset is required");
}
const command = process.env.SSH_ORIGINAL_COMMAND ?? "";
// Syncoid starts its SSH master with exit, then checks it with echo -n.
if (command === "exit" || command === "echo -n") process.exit(0);
const segments = parseForcedCommand(command, dataset);
const exitCode = await executePipeline(segments);
process.exit(exitCode);

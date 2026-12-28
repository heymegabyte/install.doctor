// Operator-only release. No network access or provider configuration is needed.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  linkSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";

function digest(data: Buffer | string) {
  return createHash("sha256").update(data).digest("hex");
}

// heymegabyte/theme.tools 8b9e024fca644e32d469b671a3abbc0fa535efb9
// OpenSpec 1.16.0 generated for OpenCode with the core profile.
interface PinnedFiles {
  "theme-tools/SKILL.md": string;
  "theme-tools/build-site.mjs": string;
  "openspec-apply-change/SKILL.md": string;
}
export const pins: Readonly<PinnedFiles> = Object.freeze({
  "theme-tools/SKILL.md":
    "7428f04df295baf435a64bdf8aaca353ca24c813f3d6f8d391716f449593a2c5",
  "theme-tools/build-site.mjs":
    "97d7e2f4ecdf1d7e582e656ae03c77b68f4624586a5c26f25cd7450904cd42e3",
  "openspec-apply-change/SKILL.md":
    "dc3c6d593c8db682565eece514bbdaf6a6ef658add40f38dbac60b767bac6900",
});
export const releaseId = digest(JSON.stringify(pins));

export function plan(home: string) {
  const root = join(home, ".local/share/agent-skills-runtime");
  const release = join(root, "portable", releaseId);
  const receipt = join(root, "theme-and-apply.receipt");
  const registration = (client: string, skill: string) => {
    const parent = join(home, client, "skills");
    return { parent, slot: join(parent, skill), target: join(release, skill) };
  };
  return {
    root,
    release,
    receipt,
    links: [
      registration(".agents", "theme-tools"),
      registration(".claude", "theme-tools"),
      registration(".config/opencode", "openspec-apply-change"),
    ],
  };
}

function requirePhysical(
  path: string,
  kind: "directory" | "file",
  privateMode = true,
  fileLinks = 1,
) {
  const info = lstatSync(path);
  if (
    (kind === "file"
      ? !info.isFile() || info.nlink !== fileLinks
      : !info.isDirectory()) ||
    realpathSync(path) !== path ||
    info.uid !== process.getuid?.() ||
    info.mode & (privateMode ? 0o077 : 0o002)
  ) {
    throw new Error("Unexpected release or profile path");
  }
}

function present(path: string) {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

function verifyPayload(release: string, expected: typeof pins) {
  requirePhysical(release, "directory");
  const tree = (directory: string, names: string[]) => {
    if (
      JSON.stringify(readdirSync(directory).sort()) !==
      JSON.stringify(names.sort())
    ) {
      throw new Error("Unexpected release inventory");
    }
  };
  tree(release, ["theme-tools", "openspec-apply-change"]);
  for (const skill of ["theme-tools", "openspec-apply-change"]) {
    const dir = join(release, skill);
    requirePhysical(dir, "directory");
    const prefix = skill + "/";
    tree(
      dir,
      Object.keys(pins)
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length)),
    );
  }
  for (const name of Object.keys(pins) as (keyof typeof pins)[]) {
    const file = join(release, name);
    requirePhysical(file, "file");
    if (
      lstatSync(file).size > 131072 ||
      digest(readFileSync(file)) !== expected[name]
    ) {
      throw new Error("Unexpected release digest");
    }
  }
}

function flushDirectory(directory: string) {
  const fd = openSync(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

interface Registration {
  parent: string;
  slot: string;
  target: string;
}

function linked(link: Registration) {
  const s = lstatSync(link.slot, { throwIfNoEntry: false });
  if (!s) return false;
  if (
    !s.isSymbolicLink() ||
    s.uid !== process.getuid?.() ||
    readlinkSync(link.slot) !== link.target
  )
    throw new Error("Registration drift");
  return true;
}

function withLock<T>(root: string, action: () => T): T {
  const fd = openSync(
    root,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW,
  );
  try {
    // The inherited descriptor shares the open file description. The kernel
    // releases the lease when this process closes the last reference.
    if (
      process.platform === "linux" &&
      spawnSync("/usr/bin/flock", ["-xn", "3"], {
        stdio: ["ignore", "ignore", "ignore", fd],
      }).status !== 0
    ) {
      throw new Error("Installer busy or lock unavailable");
    }
    return action();
  } finally {
    closeSync(fd);
  }
}

// A completed receipt can temporarily have two links if the process ended
// after atomic publication and before the private staging name was removed.
function stagedTwin(root: string, receipt: string) {
  const live = lstatSync(receipt);
  if (live.nlink === 1) return;
  if (!live.isFile() || live.nlink !== 2) throw new Error("Receipt link drift");
  for (const name of readdirSync(root)) {
    if (
      !/^\.theme-apply-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pending$/.test(
        name,
      )
    )
      continue;
    const slot = join(root, name);
    const candidate = lstatSync(slot);
    if (
      candidate.isFile() &&
      live.dev === candidate.dev &&
      live.ino === candidate.ino
    )
      return slot;
  }
  throw new Error("Receipt has an unrelated hard link");
}

function publishReceipt(root: string, receipt: string, record: string) {
  const pending = join(root, ".theme-apply-" + randomUUID() + ".pending");
  const fd = openSync(pending, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, record);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // link(2) fails if the destination is already occupied.
    linkSync(pending, receipt);
    flushDirectory(root);
  } finally {
    unlinkSync(pending);
    flushDirectory(root);
  }
}

export function manage(
  home: string,
  mode: "check" | "verify" | "apply" | "rollback",
  expected: typeof pins = pins,
) {
  const { root, receipt, links, release } = plan(home);
  requirePhysical(root, "directory");
  if (!["check", "verify", "apply", "rollback"].includes(mode))
    throw new Error("Unknown operation");
  return withLock(root, () => {
    requirePhysical(dirname(release), "directory");
    verifyPayload(release, expected);
    for (const { parent } of links) requirePhysical(parent, "directory", false);
    const recorded = present(receipt);
    const record =
      JSON.stringify({ releaseId, digests: expected, links }) + "\n";
    const twin = recorded ? stagedTwin(root, receipt) : undefined;
    if (recorded) {
      requirePhysical(receipt, "file", true, twin ? 2 : 1);
      if (
        lstatSync(receipt).size !== Buffer.byteLength(record) ||
        readFileSync(receipt, "utf8") !== record
      )
        throw new Error("Receipt drift");
    }
    const count = () => links.map(linked).filter(Boolean).length;
    const initial = count();
    if (!recorded && initial) throw new Error("Unmanaged registration");
    if (mode === "check") return { registered: initial, changed: 0 };
    if (mode === "verify" && (!recorded || initial !== links.length))
      throw new Error("Incomplete registration");
    if (twin && (mode === "apply" || mode === "rollback")) {
      if (stagedTwin(root, receipt) !== twin)
        throw new Error("Receipt staging changed");
      unlinkSync(twin);
      flushDirectory(root);
    }
    if (mode === "apply" && !recorded) publishReceipt(root, receipt, record);
    let changed = 0;
    for (const link of links) {
      const active = linked(link);
      if (!active && mode === "apply") {
        symlinkSync(link.target, link.slot, "dir");
        flushDirectory(link.parent);
        changed++;
      } else if (active && mode === "rollback") {
        unlinkSync(link.slot);
        flushDirectory(link.parent);
        changed++;
      }
    }
    const registered = count();
    if (registered !== (mode === "rollback" ? 0 : links.length))
      throw new Error("Postcondition failed");
    if (mode === "rollback" && recorded) {
      unlinkSync(receipt);
      flushDirectory(root);
    }
    return { registered, changed };
  });
}

if (import.meta.main) {
  const [, , mode] = process.argv;
  if (mode === "id" && process.argv.length === 3) {
    console.log(releaseId);
  } else {
    if (
      process.platform !== "linux" ||
      process.getuid?.() !== 1000 ||
      hostname().split(".")[0] !== "legion" ||
      homedir() !== "/home/ubuntu" ||
      process.argv.length !== 3 ||
      (mode !== "check" &&
        mode !== "verify" &&
        mode !== "apply" &&
        mode !== "rollback")
    )
      throw new Error(
        "Expected the local Legion operator and one release operation",
      );
    console.log(JSON.stringify({ releaseId, ...manage(homedir(), mode) }));
  }
}

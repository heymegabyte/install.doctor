import { lstat, mkdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { installVelornLinuxApplication, verifyVelornLinuxApplication } from './velorn-linux.js';
import { installVelornMacApplication, verifyVelornMacApplication } from './velorn-macos.js';
import { selectVelornDesktopRelease } from './velorn-release.js';

const desktopRoles = new Set(['workstation', 'macos', 'ubuntu', 'debian', 'fedora', 'silverblue', 'arch', 'alpine']);

async function ownedDirectory(path: string, mode: number): Promise<string> {
  try {
    await mkdir(path, { mode });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
  const metadata = await lstat(path);
  if (!metadata.isDirectory() || metadata.uid !== process.geteuid?.() || (metadata.mode & 0o022) !== 0) {
    throw new Error('Velorn user directory has unsafe ownership or permissions');
  }
  return realpath(path);
}

export async function installDefaultVelornDesktop(input: {
  profile: string;
  role: string;
  headless: boolean;
  restricted: boolean;
  offline?: boolean;
  verifyOnly?: boolean;
}) {
  if (!desktopRoles.has(input.role)) return { status: 'skipped', reason: 'role' } as const;
  const selection = selectVelornDesktopRelease({
    os: process.platform, arch: process.arch, profile: input.profile, headless: input.headless, restricted: input.restricted,
  });
  if (selection.status === 'skipped') return selection;
  const uid = process.geteuid?.();
  if (!uid) throw new Error('Velorn must install as the enrolled non-root user');

  const home = homedir();
  if (!isAbsolute(home)) throw new Error('Velorn user home must be absolute');
  const homeInfo = await lstat(home);
  if (!homeInfo.isDirectory() || homeInfo.uid !== uid || (homeInfo.mode & 0o022) !== 0) {
    throw new Error('Velorn requires a real home directory owned by the enrolled user');
  }
  const resolvedHome = await realpath(home);
  if (input.verifyOnly) {
    if (selection.descriptor.packageType === 'dmg') {
      return verifyVelornMacApplication({ ...input, applicationsRoot: join(resolvedHome, 'Applications') });
    }
    return verifyVelornLinuxApplication({ ...input, dataRoot: join(resolvedHome, '.local', 'share') });
  }
  const cache = await ownedDirectory(join(resolvedHome, process.platform === 'darwin' ? 'Library' : '.cache'), 0o700);
  const platformCache = process.platform === 'darwin' ? await ownedDirectory(join(cache, 'Caches'), 0o700) : cache;
  const cacheRoot = await ownedDirectory(join(platformCache, 'install-doctor-velorn'), 0o700);

  if (selection.descriptor.packageType === 'dmg') {
    const applicationsRoot = await ownedDirectory(join(resolvedHome, 'Applications'), 0o755);
    return installVelornMacApplication({ ...input, cacheRoot, applicationsRoot });
  }
  const local = await ownedDirectory(join(resolvedHome, '.local'), 0o700);
  const dataRoot = await ownedDirectory(join(local, 'share'), 0o755);
  return installVelornLinuxApplication({ ...input, cacheRoot, dataRoot });
}

import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readlink, realpath, rename, rm, rmdir, symlink } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { fetchImmutableDesktopPackage } from './immutable-artifact.js';
import { selectVelornDesktopRelease } from './velorn-release.js';

const execute = promisify(execFile);
const identifier = 'com.comfystudio.app';
const signingTeam = '4T66ZQ5AC3';
const commandOptions = { timeout: 120_000, maxBuffer: 1024 * 1024 };

type MacInstallInput = {
  profile: string;
  headless: boolean;
  restricted: boolean;
  cacheRoot: string;
  offline?: boolean;
};

type MacEligibility = Pick<MacInstallInput, 'profile' | 'headless' | 'restricted'>;

function selectMacRelease(input: MacEligibility) {
  const selection = selectVelornDesktopRelease({
    os: process.platform,
    arch: process.arch,
    profile: input.profile,
    headless: input.headless,
    restricted: input.restricted,
  });
  if (selection.status === 'skipped') return selection;
  if (selection.descriptor.packageType !== 'dmg') {
    return { status: 'skipped', reason: 'unsupported-platform' } as const;
  }

  return selection;
}

async function verifyOwnedDirectory(path: string, forbiddenMode = 0o022): Promise<string> {
  if (!isAbsolute(path)) throw new Error('Velorn directory must be absolute');
  const metadata = await lstat(path);
  if (!metadata.isDirectory() || metadata.uid !== process.geteuid?.() || (metadata.mode & forbiddenMode) !== 0) {
    throw new Error('Velorn directory must be a real directory with safe user ownership and permissions');
  }
  return realpath(path);
}

/** Return a verified application bundle in a private, same-volume staging directory. */
export async function stageVelornMacApplication(input: MacInstallInput & { stagingRoot: string }) {
  const selection = selectMacRelease(input);
  if (selection.status === 'skipped') return selection;
  const stagingRoot = await verifyOwnedDirectory(input.stagingRoot);
  const disk = await fetchImmutableDesktopPackage({
    descriptor: selection.descriptor, cacheRoot: input.cacheRoot, offline: input.offline ?? false,
  });
  const stage = await mkdtemp(join(stagingRoot, '.velorn-stage-'));
  const mounted = await mkdtemp(join(stagingRoot, '.velorn-mount-')).catch(async (error: unknown) => {
    await rm(stage, { recursive: true });
    throw error;
  });
  const app = join(stage, 'Velorn.app');
  try {
    try {
      await execute('/usr/sbin/diskutil', ['image', 'attach', '--readOnly', '--nobrowse', '--mountPoint', mounted, disk.candidatePath], commandOptions);
      try {
        const source = join(mounted, 'Velorn.app');
        if (!(await lstat(source)).isDirectory()) throw new Error('Velorn disk image has no real Velorn.app bundle');
        await execute('/usr/bin/ditto', [source, app], commandOptions);
      } finally {
        await execute('/usr/sbin/diskutil', ['eject', mounted], commandOptions);
      }
    } finally {
      // A failed eject leaves an active mount for operator recovery. Never recurse into it.
      await rmdir(mounted).catch(() => undefined);
    }

    await verifyApp(app, selection.descriptor.version, selection.descriptor.platform.arch);
    return { status: 'staged', app, stage, version: selection.descriptor.version, sha256: disk.sha256 } as const;
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
}

async function verifyApp(app: string, version: string, arch: 'x64' | 'arm64'): Promise<void> {
  if (!(await lstat(app)).isDirectory()) throw new Error('Installed Velorn bundle must be a real directory');
  const plist = join(app, 'Contents', 'Info.plist');
  for (const [field, value] of [
    ['CFBundleIdentifier', identifier],
    ['CFBundleShortVersionString', version],
    ['CFBundleExecutable', 'Velorn'],
  ] as const) {
    const { stdout } = await execute('/usr/bin/plutil', ['-extract', field, 'raw', plist], commandOptions);
    if (stdout.trim() !== value) throw new Error(`Velorn application has unexpected ${field}`);
  }
  const architecture = arch === 'arm64' ? 'arm64' : 'x86_64';
  const { stdout: binaryFormat } = await execute('/usr/bin/file', ['-b', join(app, 'Contents', 'MacOS', 'Velorn')], commandOptions);
  if (binaryFormat.trim() !== `Mach-O 64-bit executable ${architecture}`) {
    throw new Error('Velorn application executable has the wrong architecture');
  }
  await execute('/usr/bin/codesign', [
    '--verify', '--deep', '--strict',
    '-R', `=anchor apple generic and identifier "${identifier}" and certificate leaf[subject.OU] = "${signingTeam}"`,
    app,
  ], commandOptions);
  await execute('/usr/sbin/spctl', ['--assess', '--type', 'execute', app], commandOptions);
}

function errno(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

async function readManagedLauncher(launcher: string): Promise<string | null> {
  let target: string;
  try {
    target = await readlink(launcher);
  } catch (error) {
    if (errno(error, 'ENOENT')) return null;
    if (errno(error, 'EINVAL')) throw new Error('An unmanaged Velorn application already exists');
    throw error;
  }
  if (!/^\.install-doctor-velorn\/[a-f0-9]{64}\/Velorn\.app$/.test(target)) {
    throw new Error('An unmanaged Velorn launcher already exists');
  }
  return target;
}

export async function installVelornMacApplication(input: MacInstallInput & { applicationsRoot: string }) {
  const selection = selectMacRelease(input);
  if (selection.status === 'skipped') return selection;
  const root = await verifyOwnedDirectory(input.applicationsRoot);
  const managed = join(root, '.install-doctor-velorn');
  const launcher = join(root, 'Velorn.app');
  const previous = await readManagedLauncher(launcher);
  await mkdir(managed, { mode: 0o700 }).catch((error: unknown) => {
    if (!errno(error, 'EEXIST')) throw error;
  });
  await verifyOwnedDirectory(managed, 0o077);
  const { source, version, platform } = selection.descriptor;
  const generation = join(managed, source.sha256);
  const target = `.install-doctor-velorn/${source.sha256}/Velorn.app`;

  let existingGeneration: boolean;
  try {
    await verifyOwnedDirectory(generation, 0o077);
    existingGeneration = true;
  } catch (error) {
    if (!errno(error, 'ENOENT')) throw error;
    existingGeneration = false;
  }
  if (existingGeneration) {
    await verifyApp(join(generation, 'Velorn.app'), version, platform.arch);
  } else {
    const staged = await stageVelornMacApplication({ ...input, stagingRoot: managed });
    if (staged.status === 'skipped') return staged;
    try {
      await rename(staged.stage, generation);
    } catch (error) {
      await rm(staged.stage, { recursive: true, force: true });
      if (!errno(error, 'ENOTEMPTY') && !errno(error, 'EEXIST')) throw error;
      await verifyOwnedDirectory(generation, 0o077);
      await verifyApp(join(generation, 'Velorn.app'), version, platform.arch);
    }
  }
  if (previous === target) return { status: 'current', launcher, version } as const;

  // The generation is complete before it can become the visible launcher target.
  if (previous === null) {
    await symlink(target, launcher).catch(async (error: unknown) => {
      if (!errno(error, 'EEXIST') || await readManagedLauncher(launcher) !== target) throw error;
    });
  } else {
    const pending = await mkdtemp(join(managed, '.launcher-'));
    const linkPath = join(pending, 'Velorn.app');
    try {
      await symlink(target, linkPath);
      if (await readManagedLauncher(launcher) !== previous) throw new Error('Velorn launcher changed during activation');
      await rename(linkPath, launcher);
    } finally {
      await rm(pending, { recursive: true, force: true });
    }
  }
  return { status: 'installed', launcher, version } as const;
}

export async function verifyVelornMacApplication(input: MacEligibility & { applicationsRoot: string }) {
  const selection = selectMacRelease(input);
  if (selection.status === 'skipped') return selection;
  const { source, platform, version } = selection.descriptor;
  try {
    const root = await verifyOwnedDirectory(input.applicationsRoot);
    const launcher = join(root, 'Velorn.app');
    const target = await readManagedLauncher(launcher);
    if (target !== `.install-doctor-velorn/${source.sha256}/Velorn.app`) return { status: 'needed' } as const;
    const managed = await verifyOwnedDirectory(join(root, '.install-doctor-velorn'), 0o077);
    const generation = await verifyOwnedDirectory(join(managed, source.sha256), 0o077);
    await verifyApp(join(generation, 'Velorn.app'), version, platform.arch);
    return { status: 'current', launcher, version } as const;
  } catch (error) {
    if (errno(error, 'ENOENT')) return { status: 'needed' } as const;
    throw error;
  }
}

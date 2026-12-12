import { execFile } from 'node:child_process';
import { lstat, mkdtemp, realpath, rm, rmdir } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { fetchImmutableDesktopPackage } from './immutable-artifact.js';
import { selectVelornDesktopRelease } from './velorn-release.js';

const execute = promisify(execFile);
const identifier = 'com.comfystudio.app';
const signingTeam = '4T66ZQ5AC3';
const commandOptions = { timeout: 120_000, maxBuffer: 1024 * 1024 };

/** Return a verified application bundle in a private, same-volume staging directory. */
export async function stageVelornMacApplication(input: {
  profile: string;
  headless: boolean;
  restricted: boolean;
  cacheRoot: string;
  stagingRoot: string;
  offline?: boolean;
}) {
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

  if (!isAbsolute(input.stagingRoot)) throw new Error('Velorn staging root must be absolute');
  const metadata = await lstat(input.stagingRoot);
  if (!metadata.isDirectory() || metadata.uid !== process.geteuid?.() || (metadata.mode & 0o022) !== 0) {
    throw new Error('Velorn staging root must be a real directory owned by the current user');
  }
  const stagingRoot = await realpath(input.stagingRoot);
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

    const plist = join(app, 'Contents', 'Info.plist');
    for (const [field, value] of [
      ['CFBundleIdentifier', identifier],
      ['CFBundleShortVersionString', selection.descriptor.version],
      ['CFBundleExecutable', 'Velorn'],
    ] as const) {
      const { stdout } = await execute('/usr/bin/plutil', ['-extract', field, 'raw', plist], commandOptions);
      if (stdout.trim() !== value) throw new Error(`Velorn application has unexpected ${field}`);
    }
    const architecture = selection.descriptor.platform.arch === 'arm64' ? 'arm64' : 'x86_64';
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
    return { status: 'staged', app, stage, version: selection.descriptor.version, sha256: disk.sha256 } as const;
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
}

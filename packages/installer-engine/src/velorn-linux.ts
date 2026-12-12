import { createHash } from 'node:crypto';
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fetchImmutableDesktopPackage } from './immutable-artifact.js';
import { selectVelornDesktopRelease } from './velorn-release.js';

function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function privateDirectory(path: string, mode = 0o700, forbidden = 0o022, create = true): Promise<string> {
  if (!isAbsolute(path)) throw new Error('Velorn directory must be absolute');
  try {
    if (create) await mkdir(path, { mode });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
  const metadata = await lstat(path);
  if (!metadata.isDirectory() || metadata.uid !== process.geteuid?.() || (metadata.mode & forbidden) !== 0) {
    throw new Error('Velorn directory has unsafe ownership or permissions');
  }
  return realpath(path);
}

async function verifyImage(path: string, size: number, digest: string): Promise<void> {
  const metadata = await lstat(path);
  if (!metadata.isFile() || metadata.size !== size || metadata.uid !== process.geteuid?.()) {
    throw new Error('Velorn AppImage has invalid file metadata');
  }
  const fd = await open(path, 'r');
  try {
    const header = Buffer.alloc(20);
    const { bytesRead } = await fd.read(header, 0, header.length, 0);
    const elf = header.subarray(0, 6).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]));
    const appImage = header.subarray(8, 11).equals(Buffer.from([0x41, 0x49, 2]));
    if (bytesRead !== header.length || !elf || !appImage || header.readUInt16LE(18) !== 62) {
      throw new Error('Velorn artifact is not an x64 Type 2 AppImage');
    }
    const current = await fd.stat();
    if (current.ino !== metadata.ino || current.dev !== metadata.dev || current.size !== size) {
      throw new Error('Velorn AppImage changed during inspection');
    }
    const hash = createHash('sha256');
    for await (const chunk of fd.createReadStream({ start: 0, autoClose: false })) hash.update(chunk);
    if (hash.digest('hex') !== digest) throw new Error('Installed Velorn AppImage digest mismatch');
  } finally {
    await fd.close();
  }
}

export function renderVelornDesktopEntry(image: string): string {
  // Exec values undergo both Desktop Entry unescaping and argument parsing.
  // Reject controls, field codes, and escapes rather than generating ambiguous entries.
  if (!isAbsolute(image) || /[\x00-\x1f\x7f"\\%`$]/.test(image)) throw new Error('Unsafe Velorn desktop executable path');
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Velorn',
    'Comment=AI video production editor',
    `Exec=/usr/bin/env APPIMAGE_EXTRACT_AND_RUN=1 "${image}"`,
    'Terminal=false',
    'Categories=AudioVideo;Video;',
    'X-Install-Doctor-Package=velorn',
    '',
  ].join('\n');
}

async function readLauncher(path: string, managed: string): Promise<string | null> {
  try {
    const metadata = await lstat(path);
    if (!metadata.isFile() || metadata.uid !== process.geteuid?.() || metadata.size > 4096 || (metadata.mode & 0o022) !== 0) {
      throw new Error('An unmanaged Velorn desktop entry already exists');
    }
    const content = await readFile(path, 'utf8');
    const pathPrefix = `Exec=/usr/bin/env APPIMAGE_EXTRACT_AND_RUN=1 "${managed}/`;
    const line = content.split('\n').find(entry => entry.startsWith(pathPrefix));
    const prior = line?.slice(pathPrefix.length, -1);
    if (!prior || !/^[a-f0-9]{64}\.AppImage$/.test(prior)
      || renderVelornDesktopEntry(join(managed, prior)) !== content) {
      throw new Error('An unmanaged Velorn desktop entry already exists');
    }
    return content;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

export async function installVelornLinuxApplication(input: {
  profile: string;
  headless: boolean;
  restricted: boolean;
  dataRoot: string;
  cacheRoot: string;
  offline?: boolean;
}) {
  const selection = selectVelornDesktopRelease({
    os: process.platform, arch: process.arch, profile: input.profile, headless: input.headless, restricted: input.restricted,
  });
  if (selection.status === 'skipped') return selection;
  if (selection.descriptor.packageType !== 'appimage') return { status: 'skipped', reason: 'unsupported-platform' } as const;

  const root = await privateDirectory(input.dataRoot);
  const apps = await privateDirectory(join(root, 'applications'), 0o755);
  const managed = await privateDirectory(join(root, 'install-doctor-velorn'), 0o700, 0o077);
  const launcher = join(apps, 'com.comfystudio.app.desktop');
  const { source, version } = selection.descriptor;
  const image = join(managed, `${source.sha256}.AppImage`);
  const entry = renderVelornDesktopEntry(image);
  const previous = await readLauncher(launcher, managed);

  try {
    await verifyImage(image, source.sizeBytes, source.sha256);
    if (((await lstat(image)).mode & 0o777) !== 0o700) throw new Error('Installed Velorn AppImage is not private and executable');
  } catch (error) {
    if (!missing(error)) throw error;
    const prepared = await fetchImmutableDesktopPackage({
      descriptor: selection.descriptor, cacheRoot: input.cacheRoot, offline: input.offline ?? false,
    });
    const directory = await mkdtemp(join(managed, '.stage-'));
    try {
      const candidate = join(directory, 'Velorn.AppImage');
      await copyFile(prepared.candidatePath, candidate);
      await verifyImage(candidate, source.sizeBytes, source.sha256);
      await chmod(candidate, 0o700);
      await link(candidate, image).catch(async (error: unknown) => {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
        await verifyImage(image, source.sizeBytes, source.sha256);
        if (((await lstat(image)).mode & 0o777) !== 0o700) throw new Error('Installed Velorn AppImage is not private and executable');
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  if (entry === previous) return { status: 'current', launcher, version } as const;
  const stage = await mkdtemp(join(apps, '.velorn-'));
  try {
    const candidate = join(stage, 'velorn.desktop');
    await writeFile(candidate, entry, { flag: 'wx', mode: 0o644 });
    if (previous === null) {
      await link(candidate, launcher).catch(async (error: unknown) => {
        if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST') || await readLauncher(launcher, managed) !== entry) throw error;
      });
    } else {
      if (await readLauncher(launcher, managed) !== previous) throw new Error('Velorn desktop entry changed during activation');
      await rename(candidate, launcher);
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  return { status: 'installed', launcher, version } as const;
}

export async function verifyVelornLinuxApplication(input: {
  profile: string;
  headless: boolean;
  restricted: boolean;
  dataRoot: string;
}) {
  const selection = selectVelornDesktopRelease({
    os: process.platform, arch: process.arch, profile: input.profile, headless: input.headless, restricted: input.restricted,
  });
  if (selection.status === 'skipped') return selection;
  if (selection.descriptor.packageType !== 'appimage') return { status: 'skipped', reason: 'unsupported-platform' } as const;
  const { source, version } = selection.descriptor;
  try {
    const root = await privateDirectory(input.dataRoot, 0o700, 0o022, false);
    const apps = await privateDirectory(join(root, 'applications'), 0o755, 0o022, false);
    const managed = await privateDirectory(join(root, 'install-doctor-velorn'), 0o700, 0o077, false);
    const launcher = join(apps, 'com.comfystudio.app.desktop');
    const image = join(managed, `${source.sha256}.AppImage`);
    if (await readLauncher(launcher, managed) !== renderVelornDesktopEntry(image)) return { status: 'needed' } as const;
    await verifyImage(image, source.sizeBytes, source.sha256);
    if (((await lstat(image)).mode & 0o777) !== 0o700) throw new Error('Installed Velorn AppImage is not private and executable');
    return { status: 'current', launcher, version } as const;
  } catch (error) {
    if (missing(error)) return { status: 'needed' } as const;
    throw error;
  }
}

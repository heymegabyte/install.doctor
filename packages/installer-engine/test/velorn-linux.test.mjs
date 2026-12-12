import assert from 'node:assert/strict';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { installVelornLinuxApplication, renderVelornDesktopEntry } from '../dist/velorn-linux.js';

test('desktop entry preserves spaces and refuses ambiguous Exec values', () => {
  const launcher = renderVelornDesktopEntry('/home/user/App Files/Velorn.AppImage');
  assert.match(launcher, /^Exec=\/usr\/bin\/env APPIMAGE_EXTRACT_AND_RUN=1 "\/home\/user\/App Files\/Velorn.AppImage"$/m);
  for (const path of ['relative', '/tmp/%F', '/tmp/"evil"', '/tmp/new\nline', '/tmp/escape\\x', '/tmp/$VAR']) {
    assert.throws(() => renderVelornDesktopEntry(path), /Unsafe/);
  }
});

test('headless Linux install skips before touching app and cache directories', async () => {
  assert.deepEqual(await installVelornLinuxApplication({
    headless: true, restricted: false, profile: 'Full-Desktop', cacheRoot: '', dataRoot: '',
  }), { status: 'skipped', reason: 'headless' });
});

const cacheRoot = process.env.VELORN_LINUX_TEST_VERIFIED_CACHE;
test('real AppImage activation is repeatable and protects unmanaged desktop entries', {
  skip: !cacheRoot,
}, async t => {
  assert(cacheRoot);
  // This fixture exercises Linux file activation without executing the AppImage.
  const originalOS = Object.getOwnPropertyDescriptor(process, 'platform');
  const originalArch = Object.getOwnPropertyDescriptor(process, 'arch');
  assert(originalOS && originalArch);
  Object.defineProperty(process, 'platform', { ...originalOS, value: 'linux' });
  Object.defineProperty(process, 'arch', { ...originalArch, value: 'x64' });
  t.after(() => {
    Object.defineProperty(process, 'platform', originalOS);
    Object.defineProperty(process, 'arch', originalArch);
  });

  const dataRoot = await mkdtemp(join(tmpdir(), 'velorn-linux-'));
  t.after(() => rm(dataRoot, { recursive: true, force: true }));
  const input = { headless: false, restricted: false, profile: 'Full-Desktop', cacheRoot, dataRoot, offline: true };
  const installed = await installVelornLinuxApplication(input);
  assert.equal(installed.status, 'installed');
  const launch = await readFile(installed.launcher, 'utf8');
  const executable = launch.match(/^Exec=.*"([^"]+)"$/m)?.[1];
  assert(executable);
  assert.equal((await lstat(executable)).mode & 0o777, 0o700);
  assert.equal((await lstat(executable)).size, 419_967_064);

  const repeated = await installVelornLinuxApplication({ ...input, cacheRoot: join(dataRoot, 'missing-cache') });
  assert.equal(repeated.status, 'current');
  await writeFile(installed.launcher, '[Desktop Entry]\nName=My own Velorn\n');
  await assert.rejects(installVelornLinuxApplication(input), /unmanaged/);
  assert.match(await readFile(installed.launcher, 'utf8'), /My own Velorn/);
});

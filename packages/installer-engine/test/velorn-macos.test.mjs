import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readlink, realpath, rename, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { installVelornMacApplication } from '../dist/velorn-macos.js';

const profile = { profile: 'Full-Desktop', headless: false, restricted: false, offline: true };

test('headless installation exits before touching the application or cache directories', async () => {
  const result = await installVelornMacApplication({
    ...profile, headless: true, applicationsRoot: '', cacheRoot: '',
  });
  assert.deepEqual(result, { status: 'skipped', reason: 'headless' });
});

const cacheRoot = process.env.VELORN_MAC_TEST_VERIFIED_CACHE;
test('real macOS activation is repeatable and preserves an unmanaged launcher', {
  skip: process.platform !== 'darwin' || !cacheRoot,
}, async t => {
  assert(cacheRoot);
  const applicationsRoot = await mkdtemp(join(tmpdir(), 'velorn-applications-'));
  t.after(() => rm(applicationsRoot, { recursive: true, force: true }));
  const input = { ...profile, applicationsRoot, cacheRoot };
  const launcher = join(applicationsRoot, 'Velorn.app');

  await mkdir(launcher);
  await assert.rejects(installVelornMacApplication(input), /unmanaged/);
  assert((await lstat(launcher)).isDirectory());
  await rm(launcher, { recursive: true });

  const installed = await installVelornMacApplication(input);
  assert.equal(installed.status, 'installed');
  const target = await readlink(launcher);
  assert.match(target, /^\.install-doctor-velorn\/[a-f0-9]{64}\/Velorn\.app$/);
  assert((await lstat(await realpath(launcher))).isDirectory());

  const repeated = await installVelornMacApplication({ ...input, cacheRoot: join(applicationsRoot, 'missing-cache') });
  assert.equal(repeated.status, 'current');
  assert.equal(await readlink(launcher), target);

  // Relocate the verified bundle to model an already installed generation.
  const previous = `.install-doctor-velorn/${'a'.repeat(64)}/Velorn.app`;
  await rename(join(applicationsRoot, dirname(target)), join(applicationsRoot, dirname(previous)));
  await rm(launcher);
  await symlink(previous, launcher);
  await assert.rejects(installVelornMacApplication({ ...input, cacheRoot: join(applicationsRoot, 'missing-cache') }));
  assert.equal(await readlink(launcher), previous);
  assert((await lstat(await realpath(launcher))).isDirectory());

  const upgraded = await installVelornMacApplication(input);
  assert.equal(upgraded.status, 'installed');
  assert.equal(await readlink(launcher), target);
  assert((await lstat(join(applicationsRoot, previous))).isDirectory());

  await rm(launcher);
  await symlink('/Applications/Velorn.app', launcher);
  await assert.rejects(installVelornMacApplication(input), /unmanaged/);
  assert.equal(await readlink(launcher), '/Applications/Velorn.app');
});

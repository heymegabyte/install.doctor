import assert from 'node:assert/strict';
import test from 'node:test';
import { selectVelornDesktopRelease } from '../dist/velorn-release.js';

const desktop = { os: 'linux', arch: 'x64', profile: 'Standard-Desktop', headless: false, restricted: false };

test('selects exact architecture-specific assets for approved desktop profiles', () => {
  for (const [os, arch, file, size] of [
    ['linux', 'x64', 'linux-x86_64.AppImage', 419_967_064],
    ['darwin', 'x64', 'mac-x64.dmg', 422_673_179],
    ['darwin', 'arm64', 'mac-arm64.dmg', 401_611_051],
  ]) {
    for (const profile of ['Standard-Desktop', 'Full-Desktop']) {
      const result = selectVelornDesktopRelease({ ...desktop, os, arch, profile });
      assert.equal(result.status, 'selected');
      assert.equal(result.descriptor.source.url, `https://github.com/VelornLabs/velorn/releases/download/v0.4.6/Velorn-0.4.6-${file}`);
      assert.equal(result.descriptor.source.sizeBytes, size);
    }
  }
});

test('skips headless, restricted, non-desktop and unsupported profiles before preparation', () => {
  assert.deepEqual(selectVelornDesktopRelease({ ...desktop, headless: true, profile: 'Full-Desktop' }), { status: 'skipped', reason: 'headless' });
  assert.deepEqual(selectVelornDesktopRelease({ ...desktop, restricted: true }), { status: 'skipped', reason: 'restricted' });
  assert.deepEqual(selectVelornDesktopRelease({ ...desktop, profile: 'Standard' }), { status: 'skipped', reason: 'profile' });
  assert.deepEqual(selectVelornDesktopRelease({ ...desktop, arch: 'arm64' }), { status: 'skipped', reason: 'unsupported-platform' });
  assert.deepEqual(selectVelornDesktopRelease({ ...desktop, os: 'win32' }), { status: 'skipped', reason: 'unsupported-platform' });
  assert.throws(() => selectVelornDesktopRelease({ ...desktop, headless: 'false' }));
});

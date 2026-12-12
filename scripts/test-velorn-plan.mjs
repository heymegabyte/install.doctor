import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const provisioner = await readFile(new URL('./provision.sh', import.meta.url), 'utf8');
const start = provisioner.indexOf('const velornProfile =');
const end = provisioner.indexOf('const rebootAssessmentTask =', start);
assert(start >= 0 && end > start, 'Expected a bounded Velorn plan block');

const candidate = provisioner.slice(start, end);
function task({ os = 'darwin', arch = 'arm64', env = {}, plan = {} } = {}) {
  const rawPlan = { softwareGroup: 'Standard', role: 'workstation', offline: false, consents: { network: true }, ...plan };
  return runInNewContext(candidate + '\nvelornTask;', {
    rawPlan, process: { platform: os, arch, env, execPath: '/runtime/node' },
    operationEnvironment: {}, role: rawPlan.role, platform: os, arch, task: { id: 'provision.chezmoi' },
    digest: JSON.stringify,
  });
}

const mac = task();
assert.equal(mac.id, 'desired.velorn-desktop');
assert.equal(mac.consent, 'network');
assert.equal(mac.privilege, 'user');
assert.equal(mac.dependencies.join(','), 'provision.chezmoi');
assert.match(mac.inputDigest, /Standard-Desktop/);
assert.match(task({ os: 'linux', arch: 'x64', env: { WAYLAND_DISPLAY: 'wayland-0' }, plan: { softwareGroup: 'Full-Desktop' } }).inputDigest, /Full-Desktop/);
for (const settings of [
  { os: 'linux', arch: 'x64' },
  { os: 'linux', arch: 'arm64', env: { DISPLAY: ':0' } },
  { plan: { role: 'server' } },
  { plan: { softwareGroup: 'Minimal' } },
  { plan: { offline: true } },
  { plan: { consents: { network: false } } },
  { env: { HEADLESS_INSTALL: 'true' } },
  { env: { WORK_ENVIRONMENT: 'true' } },
  { env: { RESTRICTED_ENVIRONMENT: 'yes' } },
]) {
  assert.equal(task(settings), null, JSON.stringify(settings));
}
console.log('PASS Velorn default provisioning task eligibility and authorization');

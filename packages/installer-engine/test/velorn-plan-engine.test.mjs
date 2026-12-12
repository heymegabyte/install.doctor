import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';

const run = promisify(execFile);
const fixtureCache = process.env.VELORN_MAC_TEST_VERIFIED_CACHE;
const workspace = fileURLToPath(new URL('../../../', import.meta.url));
const provisioner = join(workspace, 'scripts', 'provision.sh');
const engine = join(workspace, 'packages', 'installer-engine', 'dist', 'cli.js');
test('approved Velorn task installs through the engine and records verified evidence', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64' || !fixtureCache,
}, async t => {
  assert(fixtureCache);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'velorn-engine-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const home = join(root, 'home');
  const cache = join(home, 'Library', 'Caches', 'install-doctor-velorn');
  await mkdir(cache, { recursive: true, mode: 0o700 });
  const asset = '9e6b9c20fc4af40c70c021966d586d971d0cc4f158e7f95d18d1559fe23b1d44';
  await copyFile(join(fixtureCache, asset), join(cache, asset));
  const assetPath = join(cache, asset);
  await run('/bin/chmod', ['0600', assetPath]);
  /** @param {string | Buffer} value */
  const sha = value => createHash('sha256').update(value).digest('hex');
  const engineDigest = sha(await readFile(engine));
  const source = await readFile(provisioner, 'utf8');
  const taskSource = source.slice(source.indexOf('const velornProfile ='), source.indexOf('const rebootAssessmentTask ='));
  const parent = {
    schemaVersion: 1, id: 'provision.chezmoi', inputDigest: sha('fixture'),
    dependencies: [], predicate: 'host-supported', requiredCapabilities: [],
    operations: { check: 'fixture-check', apply: 'fixture-apply', verify: 'fixture-verify' },
    timeoutMs: 30_000, retry: { class: 'never', maxAttempts: 1, backoffMs: 0 },
    resources: { cpu: 1, memoryMiB: 32, network: false }, privilege: 'user', network: 'none',
    consent: 'none', lockDomains: [], cleanup: 'none', compensation: 'none',
  };
  const { task, operationEnv } = runInNewContext(taskSource + '\n({ task: velornTask, operationEnv: velornEnvironment });', {
    rawPlan: { softwareGroup: 'Full', role: 'workstation', offline: false, consents: { network: true } },
    process: { platform: 'darwin', arch: 'arm64', execPath: process.execPath,
      env: { INSTALL_DOCTOR_ENGINE_PATH: engine, INSTALL_DOCTOR_ENGINE_SHA256: engineDigest } },
    operationEnvironment: { INSTALL_DOCTOR_ROLE: 'workstation', INSTALL_DOCTOR_OFFLINE: 'true' },
    role: 'workstation', platform: 'darwin', arch: 'arm64', task: parent,
    digest: (/** @type {unknown} */ value) => sha(JSON.stringify(value)),
  });
  /** @type {Record<string, {argv: string[], env?: Record<string, string>}>} */
  const operations = Object.fromEntries(Object.values(parent.operations).map(id => [id, { argv: ['/usr/bin/true'] }]));
  for (const command of Object.values(task.operations)) {
    operations[command] = { argv: ['/bin/bash', provisioner, '--engine-operation', command], env: operationEnv };
  }
  const invocation = {
    schemaVersion: 1, command: 'plan', runId: 'velorn-dag-fixture', releaseId: 'fixture-release',
    facts: { schemaVersion: 1, hostId: 'fixture', collectedAt: new Date().toISOString(), os: 'darwin',
      osVersion: '27.2', arch: 'arm64', environment: 'native', roles: ['workstation'], packageManagers: [], capabilities: [] },
    desiredState: { schemaVersion: 1, revision: 'fixture-revision', hostId: 'fixture', packages: [], services: [], consents: ['network'], offline: false },
    plan: { tasks: [parent, task], selectedTaskIds: [task.id], executionPolicy: { maxConcurrency: 1, resourceLimits: { cpu: 2, memoryMiB: 512, networkConcurrency: 1 } } },
    operations,
  };
  const input = join(root, 'invocation.json');
  /** @param {object} body */
  async function call(body) {
    await writeFile(input, JSON.stringify(body), { mode: 0o600 });
    const { stdout } = await run(process.execPath, [engine, '--input', input], {
      env: { HOME: home, PATH: process.env.PATH }, timeout: 120_000, maxBuffer: 1024 * 1024,
    });
    return JSON.parse(stdout);
  }
  const planned = await call(invocation);
  assert(planned.digest);
  const stateRoot = join(root, 'state');
  const result = await call({ ...invocation, command: 'run', approvedPlanDigest: planned.digest, renderer: 'json', stateRoot });
  assert.equal(result.receipt.status, 'success');
  const proof = await call({ schemaVersion: 1, command: 'task-evidence', stateRoot, runId: invocation.runId, planDigest: planned.digest, taskId: task.id });
  assert.equal(proof.status, 'verified');
  assert((await lstat(join(home, 'Applications', 'Velorn.app'))).isSymbolicLink());
});

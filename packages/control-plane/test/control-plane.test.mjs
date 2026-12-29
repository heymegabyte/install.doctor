import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { z } from 'zod';
import { DeviceAuthorizationRequestSchema } from '../../aid-core/dist/device-authorization.js';
import { blueprintDigest, exportMarkdown, validateEnvironment } from '../../aid-core/dist/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distIndexPath = path.resolve(__dirname, '../dist/index.js');

const errorResponse = z.looseObject({ error: z.string() });
const oracleResponse = z.looseObject({ unlocked: z.boolean(), codeName: z.string() });
const pairingResponse = z.looseObject({
  code: z.string(), pollSecret: z.string(), verifyUrl: z.string(), tenant: z.string(),
});
const authorizationResponse = z.looseObject({ request: DeviceAuthorizationRequestSchema });
const targetCredentialResponse = z.looseObject({
  status: z.literal('approved'), credential: z.string(), credentialId: z.string(),
});
const pairedCredentialResponse = z.looseObject({
  deviceId: z.string(), token: z.string(), expiresAt: z.string(),
});


/**
 * Load the bundled Cloudflare Worker (`dist/index.js` emitted by `wrangler deploy --dry-run --outdir dist`)
 * by shimming the `cloudflare:workers` module import with an in-memory mock environment.
 */
async function loadWorkerApp() {
  assert.ok(fs.existsSync(distIndexPath), 'dist/index.js must exist (run `npm run check` first)');
  const rawCode = fs.readFileSync(distIndexPath, 'utf8');
  const mockModuleDataUrl =
    'data:text/javascript,' +
    encodeURIComponent(
      `import { DatabaseSync } from 'node:sqlite';
      const sqlite = new DatabaseSync(':memory:');
      sqlite.exec(\`
        CREATE TABLE IF NOT EXISTS "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
        CREATE TABLE IF NOT EXISTS "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
        CREATE TABLE IF NOT EXISTS "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
        CREATE TABLE IF NOT EXISTS "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
        CREATE TABLE IF NOT EXISTS "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);
        CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");
        CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");
        CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
        CREATE TABLE IF NOT EXISTS "passkey" (
          "id" text not null primary key, "name" text, "publicKey" text not null,
          "userId" text not null references "user" ("id") on delete cascade,
          "credentialID" text not null, "counter" integer not null, "deviceType" text not null,
          "backedUp" integer not null, "transports" text, "createdAt" date, "aaguid" text
        );
        CREATE INDEX IF NOT EXISTS "passkey_userId_idx" ON "passkey" ("userId");
        CREATE INDEX IF NOT EXISTS "passkey_credentialID_idx" ON "passkey" ("credentialID");
        CREATE TABLE IF NOT EXISTS pairings (
          code text primary key, poll_sha256 text not null unique, tenant text not null, label text,
          permissions text, status text not null, device_id text, created_at text not null,
          expires_at text not null, approved_at text, claimed_at text,
          machine_fingerprint text, profile_revision text, owner_actor text,
          decided_by text, denied_at text, last_polled_at text, approved_scopes text,
          profile_id text, profile_revision_digest text
        );
        CREATE TABLE IF NOT EXISTS devices (
          device_id text primary key, tenant text not null, token_sha256 text not null unique,
          label text, permissions text, created_at text not null, revoked_at text,
          pairing_code text unique references pairings(code), profile_revision text,
          machine_fingerprint text, expires_at text, profile_id text, profile_revision_digest text
        );
        CREATE TABLE IF NOT EXISTS device_authorizations (
          request_id text primary key, verification_code text not null unique,
          poll_sha256 text not null unique, request_json text not null,
          tenant_id text not null, profile_id text not null, profile_revision text not null,
          profile_revision_digest text not null, target_key_fingerprint text not null,
          machine_label text not null, requested_scopes text not null, approved_scopes text,
          status text not null, created_at text not null, expires_at text not null,
          approved_at text, denied_at text, cancelled_at text, claimed_at text, last_polled_at text
        );
        CREATE TABLE IF NOT EXISTS device_authorization_credentials (
          credential_id text primary key, request_id text not null unique references device_authorizations(request_id),
          secret_sha256 text not null unique, tenant_id text not null, profile_id text not null,
          target_key_fingerprint text not null, scopes text not null, issued_at text not null,
          expires_at text not null, revoked_at text
        );
        CREATE TABLE IF NOT EXISTS blueprints (
          tenant text primary key, markdown text not null, updated_at text not null
        );
        CREATE TABLE IF NOT EXISTS tenant_owner_authority (
          authority_id text primary key, tenant_id text not null, owner_actor_id text not null,
          better_auth_user_id text not null, authentication_actor text not null,
          status text not null, created_at text not null, revoked_at text
        );
        CREATE TRIGGER IF NOT EXISTS claim_pairing_after_device_insert
        AFTER INSERT ON devices WHEN NEW.pairing_code IS NOT NULL BEGIN
          UPDATE pairings SET status='claimed', claimed_at=NEW.created_at, device_id=NEW.device_id
           WHERE code=NEW.pairing_code AND status='approved' AND expires_at > NEW.created_at;
          SELECT CASE WHEN changes() != 1 THEN RAISE(ABORT, 'claim unavailable') END;
        END;
        CREATE TRIGGER IF NOT EXISTS claim_device_authorization_after_credential_insert
        AFTER INSERT ON device_authorization_credentials BEGIN
          UPDATE device_authorizations SET status='claimed', claimed_at=NEW.issued_at
           WHERE request_id=NEW.request_id AND status='approved' AND expires_at>NEW.issued_at;
          SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT, 'authorization claim unavailable') END;
        END;
      \`);
      const mockD1 = {
        prepare(rawSql) {
          const sql = rawSql
            .replace(/pragma_table_info\("([^"]+)"\)/gi, "pragma_table_info('$1')")
            .replace(/"(table|view|sqlite_%|kysely_migration|kysely_migration_lock)"/g, "'$1'");
          let bound = [];
          const stmt = {
            sql,
            bind(...args) { bound = args; return stmt; },
            async all() {
              const s = sqlite.prepare(sql);
              if (/^\\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE)\\b/i.test(sql)) {
                const info = s.run(...bound);
                return { results: [], success: true, meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) } };
              }
              const rows = s.all(...bound).map(r => ({ ...r }));
              return { results: rows, success: true, meta: {} };
            },
            async first(col) {
              const s = sqlite.prepare(sql);
              const row = s.get(...bound);
              if (!row) return null;
              const plain = { ...row };
              return col ? plain[col] : plain;
            },
            async run() {
              const s = sqlite.prepare(sql);
              const info = s.run(...bound);
              return { results: [], success: true, meta: { changes: Number(info.changes ?? 0), last_row_id: Number(info.lastInsertRowid ?? 0) } };
            },
            async raw() {
              const s = sqlite.prepare(sql);
              const rows = s.all(...bound);
              return rows.map(r => Object.values({ ...r }));
            }
          };
          return stmt;
        },
        async batch(stmts) { return Promise.all(stmts.map(s => s.all())); },
        async exec(sql) { sqlite.exec(sql); return { count: 1, duration: 1 }; }
      };
      globalThis.__AID_TEST_DB__ = mockD1;
      export const env = {
        DB: mockD1,
        AID_ADMIN_TOKEN: 'test_admin_secret_token_123456',
        BETTER_AUTH_SECRET: 'test_better_auth_secret_32_bytes_long_minimum!',
        GITHUB_CLIENT_ID: 'gh_client_test',
        GITHUB_CLIENT_SECRET: 'gh_secret_test',
        GOOGLE_CLIENT_ID: 'goog_client_test',
        GOOGLE_CLIENT_SECRET: 'goog_secret_test'
      };
      export class DurableObject {}
      export class WorkerEntrypoint {}
      export class WorkflowEntrypoint {}`
    );
  const patchedCode = rawCode.replace(/["']cloudflare:[^"']+["']/g, JSON.stringify(mockModuleDataUrl));
  const tmpBundle = path.resolve(__dirname, '../dist/.test-worker-bundle.mjs');
  fs.writeFileSync(tmpBundle, patchedCode, 'utf8');
  /** @type {unknown} */
  let module;
  try {
    module = await import(`${tmpBundle}?t=${String(Date.now())}`);
  } finally {
    fs.rmSync(tmpBundle, { force: true });
  }
  assert.ok(module && typeof module === 'object' && 'default' in module);
  const handler = module.default;
  assert.ok(handler && typeof handler === 'object' && 'fetch' in handler && typeof handler.fetch === 'function',
    'worker fixture bundle did not export a fetch handler');
  const fetchHandler = handler.fetch;
  return {
    /** @param {Request} request @param {unknown} [env] */
    async fetch(request, env) {
      /** @type {unknown} */
      const response = await Reflect.apply(fetchHandler, handler, [request, env]);
      assert.ok(response instanceof Response, 'worker fixture fetch must return a Response');
      return response;
    },
  };
}

const TEST_ENV = {
  AID_ADMIN_TOKEN: 'test_admin_secret_token_123456',
  AID_RECEIPT_SIGNING_KEY: 'test_receipt_signing_key_at_least_32_bytes_long!',
  BETTER_AUTH_SECRET: 'test_better_auth_secret_32_bytes_long_minimum!',
  INSTALL_DOCTOR_MANIFEST_URL: 'https://app.install.doctor/releases/test/manifest',
  INSTALL_DOCTOR_MANIFEST_SIGNATURE_URL: 'https://app.install.doctor/releases/test/manifest.sig',
  INSTALL_DOCTOR_RELEASE_SIGNER_ID: 'install-doctor-test',
};

/** @param {string} value */
const shellLiteral = (value) => `'${value.replaceAll("'", "'\\''")}'`;

/** @param {unknown} value @returns {value is Pick<D1Database, 'prepare' | 'batch' | 'exec'>} */
function isFixtureD1(value) {
  return value !== null && typeof value === 'object' &&
    'prepare' in value && typeof value.prepare === 'function' &&
    'batch' in value && typeof value.batch === 'function' &&
    'exec' in value && typeof value.exec === 'function';
}

function testDatabase() {
  /** @type {unknown} */
  const database = Reflect.get(globalThis, '__AID_TEST_DB__');
  assert.ok(isFixtureD1(database), 'Worker fixture did not install its D1 adapter');
  return database;
}

void test('pairing start uses a high-entropy human code and rejects oversized requests before parsing', async () => {
  const app = await loadWorkerApp();
  const env = { ...TEST_ENV, DB: testDatabase() };
  const response = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: 'pairing-security', label: 'workstation' }),
    }),
    env,
  );
  assert.equal(response.status, 201, await response.clone().text());
  const body = pairingResponse.parse(await response.json());
  assert.match(body.code, /^[2-9A-HJ-NP-Z]{4}(?:-[2-9A-HJ-NP-Z]{4}){2}$/);
  assert.equal(body.code.length, 14);
  assert.equal(body.verifyUrl, `https://app.install.doctor/pair?code=${body.code}`);

  const targetPollSecret = `aidp_${'a'.repeat(64)}`;
  const targetOwned = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: 'pairing-security', label: 'target-owned', pollSecret: targetPollSecret }),
    }), env,
  );
  assert.equal(targetOwned.status, 201, await targetOwned.clone().text());
  const targetOwnedBody = z.looseObject({ code: z.string() }).parse(await targetOwned.json());
  assert.equal('pollSecret' in targetOwnedBody, false, 'target-generated polling authority must not be echoed');
  const pending = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', {
    headers: { authorization: `Bearer ${targetPollSecret}` },
  }), env);
  assert.equal(pending.status, 200, await pending.clone().text());
  assert.deepEqual(await pending.json(), { status: 'pending' });

  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const codeBytes = Array.from(body.code.replaceAll('-', ''), character => alphabet.indexOf(character));
  const webCrypto = crypto.webcrypto;
  const originalDescriptor = Object.getOwnPropertyDescriptor(webCrypto, 'getRandomValues');
  const originalGetRandomValues = webCrypto.getRandomValues.bind(webCrypto);
  let replayedCode = false;
  webCrypto.getRandomValues = (array) => {
    if (!replayedCode && array.byteLength === 12) {
      replayedCode = true;
      assert.ok(array instanceof Uint8Array);
      array.set(codeBytes);
      return array;
    }
    originalGetRandomValues(array);
    return array;
  };
  try {
    const collisionSafe = await app.fetch(
      new Request('https://app.install.doctor/api/devices/pair/start', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
      }),
      env,
    );
    assert.equal(collisionSafe.status, 201, await collisionSafe.clone().text());
    assert.notEqual(z.looseObject({ code: z.string() }).parse(await collisionSafe.json()).code, body.code);
    assert.equal(replayedCode, true, 'test must force an issuance collision');
  } finally {
    if (originalDescriptor) Object.defineProperty(webCrypto, 'getRandomValues', originalDescriptor);
    else Reflect.deleteProperty(webCrypto, 'getRandomValues');
  }

  const oversized = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '4097' },
      body: '{}',
    }),
    env,
  );
  assert.equal(oversized.status, 413);
  assert.deepEqual(await oversized.json(), { error: 'payload_too_large', limitBytes: 4096 });

  const chunkedOversized = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: ' '.repeat(4097),
    }),
    env,
  );
  assert.equal(chunkedOversized.status, 413);
  assert.deepEqual(await chunkedOversized.json(), { error: 'payload_too_large', limitBytes: 4096 });
});

void test('v1 target authorization persists exact public binding and atomically claims target-owned authority', async () => {
  const app = await loadWorkerApp();
  const db = testDatabase();
  const desiredEnvironment = {
    schemaVersion: 4, revision: 'revision-1', appUrl: 'https://desktop.tools',
    routing: { engine: 'projectsites', preferredProvider: 'deepseek', allowPremium: false, maxTaskCostMicros: 0 },
    skills: { repository: 'heymegabyte/agent-skills', commit: 'a'.repeat(40), include: [] },
    defaults: { packages: ['git'], shellHistory: 'hishtory', tier: 'workstation' },
    roles: [{ id: 'workstation', tier: 'workstation', packages: ['ripgrep'], capabilities: ['workstation'] }],
    machines: [{ id: 'zen', os: 'linux', role: 'workstation', tier: 'workstation', capabilities: ['linux'],
      packageOverrides: { add: [], remove: [] } }],
    services: [], privacy: { shellAnalysis: 'local', screenshots: 'off', terminalInput: false, productLearning: false },
    profile: { id: 'profile-brian', revision: 'revision-1', visibility: 'public-bootstrap' },
    promptPolicy: { id: 'deterministic', version: 'v1', mode: 'deterministic-only', allowedRoutes: [] },
    secretReferences: [],
  };
  const desiredDigest = await blueprintDigest(desiredEnvironment);
  const profile = {
    id: 'profile-brian', tenantId: 'tenant-brian', slug: 'brian', revision: 'revision-1',
    digest: desiredDigest, visibility: 'public-bootstrap', enabled: true,
  };
  await db.prepare('INSERT INTO blueprints (tenant, markdown, updated_at) VALUES (?, ?, ?)')
    .bind(profile.tenantId, exportMarkdown(desiredEnvironment), new Date().toISOString()).run();
  const env = { ...TEST_ENV, DB: db, DESKTOP_TOOLS_PUBLIC_PROFILES: [profile] };
  const pollSecret = 'p'.repeat(43);
  const binding = {
    profileId: profile.id, targetPublicKey: 'A'.repeat(43),
    targetKeyFingerprint: 'b'.repeat(64), scopes: ['profile:read'], nonce: 'n'.repeat(32),
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  };
  /** @param {unknown} [body] @param {string} [secret] */
  const start = (body = { binding, machineLabel: 'Zen' }, secret = pollSecret) => app.fetch(new Request(
    'https://brian.desktop.tools/api/v1/device-authorizations/start', {
      method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
  ), env);
  const started = await start();
  assert.equal(started.status, 201, await started.clone().text());
  const authorization = authorizationResponse.parse(await started.json());
  assert.match(authorization.request.requestId, /^auth_[a-f0-9]{32}$/);
  assert.match(authorization.request.verificationCode, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  assert.deepEqual(authorization.request.binding, { tenantId: profile.tenantId, ...binding });
  assert.equal(authorization.request.pollKeyFingerprint, crypto.createHash('sha256').update(pollSecret).digest('hex'));
  assert.equal(JSON.stringify(authorization).includes(pollSecret), false);

  const stored = await db.prepare('SELECT request_json, poll_sha256, status FROM device_authorizations WHERE request_id=?')
    .bind(authorization.request.requestId).first();
  assert.ok(stored);
  assert.equal(stored.poll_sha256, crypto.createHash('sha256').update(pollSecret).digest('hex'));
  assert.equal(stored.request_json, JSON.stringify(authorization.request));
  assert.equal(stored.status, 'pending');

  const route = `https://brian.desktop.tools/api/v1/device-authorizations/${authorization.request.requestId}`;
  const poll = (secret = pollSecret) => app.fetch(new Request(`${route}/poll`, {
    method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: '{}',
  }), env);
  const pending = await poll();
  assert.equal(pending.status, 200);
  assert.deepEqual(await pending.json(), { status: 'pending' });
  const tooFast = await poll();
  assert.equal(tooFast.status, 429);
  assert.equal(tooFast.headers.get('retry-after'), '5');

  const unauthenticatedReview = await app.fetch(new Request(
    `https://desktop.tools/api/v1/device-authorizations/review?code=${authorization.request.verificationCode}`,
  ), env);
  assert.equal(unauthenticatedReview.status, 401);
  assert.deepEqual(await unauthenticatedReview.json(), { error: 'reauthentication_required' });
  await db.prepare("UPDATE device_authorizations SET status='approved', approved_scopes=?, approved_at=?, last_polled_at=NULL WHERE request_id=?")
    .bind('["profile:read"]', new Date().toISOString(), authorization.request.requestId).run();
  const claimed = await poll();
  assert.equal(claimed.status, 200, await claimed.clone().text());
  const credential = targetCredentialResponse.parse(await claimed.json());
  assert.equal(credential.status, 'approved');
  assert.match(credential.credential, /^dtc_[a-f0-9]{64}$/);
  assert.match(credential.credentialId, /^cred_[a-f0-9]{32}$/);
  const persisted = await db.prepare('SELECT secret_sha256, tenant_id, profile_id, target_key_fingerprint, scopes FROM device_authorization_credentials WHERE credential_id=?')
    .bind(credential.credentialId).first();
  assert.ok(persisted);
  assert.ok(typeof persisted.scopes === 'string');
  assert.equal(persisted.secret_sha256, crypto.createHash('sha256').update(credential.credential).digest('hex'));
  assert.deepEqual({ tenantId: persisted.tenant_id, profileId: persisted.profile_id,
    fingerprint: persisted.target_key_fingerprint, scopes: z.array(z.string()).parse(JSON.parse(persisted.scopes)) }, {
    tenantId: profile.tenantId, profileId: profile.id, fingerprint: binding.targetKeyFingerprint, scopes: binding.scopes,
  });

  const identity = await app.fetch(new Request('https://brian.desktop.tools/api/devices/me', {
    headers: { authorization: `Bearer ${credential.credential}` },
  }), env);
  assert.equal(identity.status, 200, await identity.clone().text());
  const resolvedIdentity = z.looseObject({ enrolledAt: z.string() }).parse(await identity.json());
  assert.ok(Number.isFinite(Date.parse(resolvedIdentity.enrolledAt)));
  assert.deepEqual({ ...resolvedIdentity, enrolledAt: '<timestamp>' }, {
    deviceId: credential.credentialId, tenant: profile.tenantId, label: 'Zen',
    enrolledAt: '<timestamp>', grantedPermissions: binding.scopes, profileRevision: profile.digest,
    machineFingerprint: binding.targetKeyFingerprint,
  });
  const desired = await app.fetch(new Request('https://brian.desktop.tools/api/device/current', {
    headers: { authorization: `Bearer ${credential.credential}` },
  }), env);
  assert.equal(desired.status, 200, await desired.clone().text());
  const resolvedDesired = z.looseObject({ deviceId: z.string(), digest: z.string(), markdown: z.string() }).parse(await desired.json());
  assert.equal(resolvedDesired.deviceId, credential.credentialId);
  assert.equal(resolvedDesired.digest, desiredDigest);
  assert.equal(resolvedDesired.markdown, exportMarkdown(desiredEnvironment));

  const substitutedEnvironment = structuredClone(desiredEnvironment);
  substitutedEnvironment.profile.id = 'profile-other';
  await db.prepare('UPDATE blueprints SET markdown=? WHERE tenant=?')
    .bind(exportMarkdown(substitutedEnvironment), profile.tenantId).run();
  for (const path of ['/api/device/current', '/api/device/current.md']) {
    const substituted = await app.fetch(new Request(`https://brian.desktop.tools${path}`, {
      headers: { authorization: `Bearer ${credential.credential}` },
    }), env);
    assert.equal(substituted.status, 409);
    assert.deepEqual(await substituted.json(), { error: 'desired_state_authority_mismatch' });
  }
  await db.prepare('UPDATE blueprints SET markdown=? WHERE tenant=?')
    .bind(exportMarkdown(desiredEnvironment), profile.tenantId).run();

  await db.prepare('UPDATE device_authorization_credentials SET scopes=? WHERE credential_id=?')
    .bind('["session:create"]', credential.credentialId).run();
  const deniedDesired = await app.fetch(new Request('https://brian.desktop.tools/api/device/current', {
    headers: { authorization: `Bearer ${credential.credential}` },
  }), env);
  assert.equal(deniedDesired.status, 403, 'persisted target scope is enforced on every desired-state request');
  await db.prepare('UPDATE device_authorization_credentials SET revoked_at=? WHERE credential_id=?')
    .bind(new Date().toISOString(), credential.credentialId).run();
  const revoked = await app.fetch(new Request('https://brian.desktop.tools/api/devices/me', {
    headers: { authorization: `Bearer ${credential.credential}` },
  }), env);
  assert.equal(revoked.status, 401, 'target credential revocation is effective on the next request');
  assert.equal((await poll()).status, 404, 'claimed polling authority must not replay');
  assert.equal((await poll('q'.repeat(43))).status, 404, 'substituted polling authority must be indistinguishable');

  for (const changed of [
    { ...binding, profileId: 'profile-other' },
  ]) assert.equal((await start({ binding: changed, machineLabel: 'Zen' }, 'r'.repeat(43))).status, 404);
  assert.equal((await start({ binding: { tenantId: 'tenant-other', ...binding }, machineLabel: 'Zen' }, 'u'.repeat(43))).status, 400,
    'target callers cannot submit server-owned tenant authority');

  const oversized = await start({ binding, machineLabel: 'x'.repeat(4097) }, 't'.repeat(43));
  assert.equal(oversized.status, 413, 'undeclared streaming bodies must be rejected at the byte ceiling');

  const cancellable = await start(undefined, 's'.repeat(43));
  const cancellableBody = authorizationResponse.parse(await cancellable.json());
  const cancel = await app.fetch(new Request(
    `https://brian.desktop.tools/api/v1/device-authorizations/${cancellableBody.request.requestId}/cancel`, {
      method: 'POST', headers: { authorization: `Bearer ${'s'.repeat(43)}`, 'content-type': 'application/json' }, body: '{}',
    },
  ), env);
  assert.equal(cancel.status, 204);
});

void test('pairing page preserves the canonical human code and exposes owner approve and deny paths', async () => {
  const app = await loadWorkerApp();
  const code = '2345-6789-ABCD';
  const response = await app.fetch(new Request(`https://desktop.tools/pair?code=${code}`), TEST_ENV);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, new RegExp(code));
  assert.match(html, /\/api\/devices\/pair\/owner-info/);
  assert.match(html, /\/api\/devices\/pair\/owner-decision/);
  assert.match(html, /code:OWNER_INFO\.matchingCode,matchingCode:OWNER_INFO\.matchingCode/);
  assert.match(html, /Array\.isArray\(j\.scopes\)\?j\.scopes/);
  assert.doesNotMatch(html, /code:OWNER_INFO\.code/);
  assert.match(html, /id=denyBtn/);
  assert.match(html, /id=legacyConfig class=card hidden/);
  assert.match(html, /id=legacyToken hidden/);
  assert.match(html, /if\(r\.ok\)\{\s*document\.getElementById\('legacyConfig'\)\.hidden=false;/);
  assert.match(html, /\/login\?returnTo=%2Fpair%3Fcode%3D2345-6789-ABCD/);
  const v1Code = '2345-6789';
  const v1 = await app.fetch(new Request(`https://desktop.tools/pair?code=${v1Code}`), TEST_ENV);
  const v1Html = await v1.text();
  assert.match(v1Html, new RegExp(v1Code));
  assert.match(v1Html, /var IS_V1=true/);
  assert.match(v1Html, /\/api\/v1\/device-authorizations\/review/);
  assert.match(v1Html, /\/api\/v1\/device-authorizations\/decision/);
  assert.match(v1Html, /requestId:OWNER_INFO\.requestId/);
  assert.match(v1Html, /targetKeyFingerprint:OWNER_INFO\.machineFingerprint/);
  assert.match(v1Html, /id=legacyConfig class=card hidden/);
  assert.match(v1Html, /id=legacyToken hidden/);
  const malformed = await app.fetch(new Request('https://desktop.tools/pair?code=23456789ABCD'), TEST_ENV);
  assert.doesNotMatch(await malformed.text(), /var CODE="23456789ABCD"/);
});

void test('OIDC sign-in returns to an exact pairing review without accepting an open redirect', async () => {
  const app = await loadWorkerApp();
  const code = '2345-6789-ABCD';
  const login = await app.fetch(new Request(
    `https://desktop.tools/login?returnTo=${encodeURIComponent(`/pair?code=${code}`)}`,
  ), TEST_ENV);
  assert.equal(login.status, 200);
  const loginHtml = await login.text();
  assert.match(loginHtml, /var RETURN_TO="\/pair\?code=2345-6789-ABCD"/);
  const signOut = loginHtml.indexOf("fetch('/api/auth/sign-out'");
  const signIn = loginHtml.indexOf("fetch('/api/auth/sign-in/social'");
  assert.ok(signOut >= 0 && signIn > signOut, 'a prior session is deleted before a fresh OAuth flow starts');
  assert.match(loginHtml, /sign-out'.*credentials:'include'/s);
  assert.match(loginHtml, /sign-in\/social'.*credentials:'include'/s);

  const hostile = await app.fetch(new Request(
    `https://desktop.tools/login?returnTo=${encodeURIComponent('https://evil.example/steal')}`,
  ), TEST_ENV);
  assert.equal(hostile.status, 200);
  const hostileHtml = await hostile.text();
  assert.match(hostileHtml, /var RETURN_TO="\/"/);
  assert.doesNotMatch(hostileHtml, /evil\.example/);

  const legacyLogin = await app.fetch(new Request(
    `https://app.install.doctor/login?returnTo=${encodeURIComponent(`/pair?code=${code}`)}`,
  ), TEST_ENV);
  assert.equal(legacyLogin.status, 308);
  assert.equal(legacyLogin.headers.get('location'),
    `https://desktop.tools/login?returnTo=${encodeURIComponent(`/pair?code=${code}`)}`);

  const legacySignIn = await app.fetch(new Request('https://app.install.doctor/api/auth/sign-in/social', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'github', callbackURL: `/pair?code=${code}` }),
  }), TEST_ENV);
  assert.equal(legacySignIn.status, 400);
  assert.deepEqual(await legacySignIn.json(), { error: 'canonical_auth_origin_required' });
  assert.equal(legacySignIn.headers.get('cache-control'), 'no-store');

  const legacyCallback = await app.fetch(new Request(
    'https://app.install.doctor/api/auth/callback/github?code=untrusted&state=untrusted',
  ), TEST_ENV);
  assert.equal(legacyCallback.status, 400);
  assert.deepEqual(await legacyCallback.json(), { error: 'canonical_auth_origin_required' });
});

void test('public pairing lookup normalizes malformed, unknown, and claimed responses', async () => {
  const app = await loadWorkerApp();
  const env = { ...TEST_ENV, DB: testDatabase() };
  const unavailable = { error: 'pairing_unavailable' };

  for (const code of ['', 'bad-code', '2222-2222-2222']) {
    const suffix = code ? `?code=${encodeURIComponent(code)}` : '';
    const response = await app.fetch(new Request(`https://app.install.doctor/api/devices/pair/info${suffix}`), env);
    assert.equal(response.status, 404, await response.clone().text());
    assert.deepEqual(await response.json(), unavailable);
  }

  const started = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: 'private-tenant', label: 'private-host' }),
    }),
    env,
  );
  const pairing = pairingResponse.parse(await started.json());
  const pending = await app.fetch(new Request(`https://app.install.doctor/api/devices/pair/info?code=${pairing.code}`), env);
  assert.equal(pending.status, 200);
  assert.equal(z.looseObject({ host: z.string() }).parse(await pending.json()).host, 'private-host');

  const approved = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/approve', {
      method: 'POST',
      headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ code: pairing.code }),
    }),
    env,
  );
  assert.equal(approved.status, 200);
  assert.deepEqual(await approved.clone().json(), {
    code: pairing.code, status: 'approved', authorization: 'break-glass:admin-token',
  });
  const approvalRecord = await env.DB.prepare('SELECT decided_by FROM pairings WHERE code=?').bind(pairing.code).first();
  assert.ok(approvalRecord);
  assert.equal(approvalRecord.decided_by, 'break-glass:admin-token');
  const claimed = await app.fetch(
    new Request('https://app.install.doctor/api/devices/pair/poll', {
      headers: { authorization: `Bearer ${pairing.pollSecret}` },
    }),
    env,
  );
  assert.equal(claimed.status, 200);
  const afterClaim = await app.fetch(new Request(`https://app.install.doctor/api/devices/pair/info?code=${pairing.code}`), env);
  assert.equal(afterClaim.status, 404);
  assert.deepEqual(await afterClaim.json(), unavailable);
});

void test('compatibility pairing approval is fail-closed break-glass token access', async () => {
  const app = await loadWorkerApp();
  const db = testDatabase();
  const started = await app.fetch(new Request('https://desktop.tools/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenant: 'break-glass-auth', label: 'break-glass-host' }),
  }), { ...TEST_ENV, DB: db });
  const pairing = pairingResponse.parse(await started.json());
  /** @param {Record<string, unknown>} env @param {string} [authorization] */
  const request = (env, authorization) => app.fetch(new Request('https://desktop.tools/api/devices/pair/approve', {
    method: 'POST',
    headers: { ...(authorization ? { authorization } : {}), 'content-type': 'application/json' },
    body: JSON.stringify({ code: pairing.code }),
  }), env);

  const absent = await request({ ...TEST_ENV, DB: db });
  assert.equal(absent.status, 401);
  assert.deepEqual(await absent.json(), { error: 'unauthorized' });
  const wrong = await request({ ...TEST_ENV, DB: db }, 'Bearer wrong-token');
  assert.equal(wrong.status, 401);
  assert.deepEqual(await wrong.json(), { error: 'unauthorized' });
  const unconfigured = await request({ ...TEST_ENV, DB: db, AID_ADMIN_TOKEN: undefined });
  assert.equal(unconfigured.status, 503);
  assert.deepEqual(await unconfigured.json(), { error: 'break_glass_auth_not_configured' });
  const stillPending = await db.prepare('SELECT status, decided_by FROM pairings WHERE code=?').bind(pairing.code).first();
  assert.deepEqual(stillPending, { status: 'pending', decided_by: null });
});

void test('pair claim is atomic, digest-only, binding-safe, and normalizes terminal failures', async () => {
  const app = await loadWorkerApp();
  const db = testDatabase();
  const env = { ...TEST_ENV, DB: db };
  const fingerprint = 'e'.repeat(64);
  const profileRevision = 'sha256:profile-atomic-v1';
  const started = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tenant: 'tenant-atomic', label: 'atomic-host', permissions: ['report-status'],
      machineFingerprint: fingerprint, profileRevision, ownerActor: 'owner@example.com',
    }),
  }), env);
  assert.equal(started.status, 201);
  const pairing = pairingResponse.parse(await started.json());
  await db.prepare("UPDATE pairings SET status='approved', approved_at=? WHERE code=? AND status='pending'")
    .bind(new Date().toISOString(), pairing.code).run();

  const poll = (headers = {}) => {
    /** @type {Record<string, string | undefined>} */
    const presented = {
      authorization: `Bearer ${pairing.pollSecret}`,
      'x-desktop-tools-tenant': 'tenant-atomic',
      'x-desktop-tools-profile-revision': profileRevision,
      'x-desktop-tools-device-fingerprint': fingerprint,
      ...headers,
    };
    const filtered = new Headers();
    for (const [name, value] of Object.entries(presented)) if (value !== undefined) filtered.set(name, value);
    return app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', { headers: filtered }), env);
  };
  for (const headers of [
    { 'x-desktop-tools-tenant': undefined },
    { 'x-desktop-tools-tenant': 'tenant-other' },
    { 'x-desktop-tools-profile-revision': 'sha256:profile-other' },
    { 'x-desktop-tools-device-fingerprint': 'f'.repeat(64) },
  ]) {
    const denied = await poll(headers);
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: 'claim_unavailable' });
  }

  const attempts = await Promise.all([poll(), poll()]);
  assert.equal(attempts.filter(response => response.status === 200).length, 1);
  const winner = attempts.find(response => response.status === 200);
  const loser = attempts.find(response => response.status !== 200);
  assert.ok(winner && loser);
  assert.ok([404, 429].includes(loser.status));
  const credential = pairedCredentialResponse.parse(await winner.json());
  assert.match(credential.token, /^aid_[a-f0-9]{64}$/);
  assert.ok(Date.parse(credential.expiresAt) > Date.now());
  assert.deepEqual(await loser.json(), loser.status === 429 ? { error: 'retry_later' } : { error: 'claim_unavailable' });

  const replay = await poll();
  assert.equal(replay.status, 404);
  assert.deepEqual(await replay.json(), { error: 'claim_unavailable' });
  const device = await db.prepare('SELECT token_sha256, pairing_code, tenant, permissions, profile_revision, machine_fingerprint, created_at, expires_at FROM devices WHERE device_id=?')
    .bind(credential.deviceId).first();
  assert.ok(device);
  assert.equal(device.pairing_code, pairing.code);
  assert.equal(device.tenant, 'tenant-atomic');
  assert.equal(device.profile_revision, profileRevision);
  assert.equal(device.machine_fingerprint, fingerprint);
  assert.equal(device.permissions, '["report-status"]');
  assert.notEqual(device.token_sha256, credential.token);
  assert.equal(device.token_sha256, crypto.createHash('sha256').update(credential.token).digest('hex'));
  assert.equal(device.expires_at, credential.expiresAt);
  const identity = await app.fetch(new Request('https://app.install.doctor/api/devices/me', {
    headers: { authorization: `Bearer ${credential.token}` },
  }), env);
  assert.equal(identity.status, 200);
  assert.deepEqual(await identity.json(), {
    deviceId: credential.deviceId, tenant: 'tenant-atomic', label: 'atomic-host',
    enrolledAt: device.created_at, grantedPermissions: ['report-status'],
    profileRevision, machineFingerprint: fingerprint,
  });
  await db.prepare('UPDATE devices SET expires_at=? WHERE device_id=?').bind('2026-01-01T00:00:00.000Z', credential.deviceId).run();
  const expiredIdentity = await app.fetch(new Request('https://app.install.doctor/api/devices/me', {
    headers: { authorization: `Bearer ${credential.token}` },
  }), env);
  assert.equal(expiredIdentity.status, 401);
  assert.deepEqual(await expiredIdentity.json(), { error: 'unauthorized' });

  /** @param {unknown} body */
  const revoke = (body) => app.fetch(new Request(`https://app.install.doctor/api/devices/${credential.deviceId}/revoke`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }), env);
  for (const body of [
    {},
    { tenant: 'tenant-other', deviceFingerprint: fingerprint },
    { tenant: 'tenant-atomic', deviceFingerprint: 'f'.repeat(64) },
  ]) {
    const denied = await revoke(body);
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: 'credential_unavailable' });
  }
  const revoked = await revoke({ tenant: 'tenant-atomic', deviceFingerprint: fingerprint });
  assert.equal(revoked.status, 200);
  assert.equal(z.looseObject({ deviceId: z.string() }).parse(await revoked.json()).deviceId, credential.deviceId);
  const revokeReplay = await revoke({ tenant: 'tenant-atomic', deviceFingerprint: fingerprint });
  assert.equal(revokeReplay.status, 404);
  assert.deepEqual(await revokeReplay.json(), { error: 'credential_unavailable' });

  const legacyEnrollment = await app.fetch(new Request('https://app.install.doctor/api/devices/enroll', {
    method: 'POST',
    headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ tenant: 'tenant-legacy', label: 'legacy-host' }),
  }), env);
  assert.equal(legacyEnrollment.status, 201);
  const legacy = z.looseObject({ deviceId: z.string() }).parse(await legacyEnrollment.json());
  const legacyRevocation = await app.fetch(new Request(`https://app.install.doctor/api/devices/${legacy.deviceId}/revoke`, {
    method: 'POST', headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' }, body: '{}',
  }), env);
  assert.equal(legacyRevocation.status, 200, 'legacy unbound admin revocation remains compatible');

  for (const status of ['denied', 'claimed']) {
    const another = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant: `tenant-${status}` }),
    }), env);
    const terminal = pairingResponse.parse(await another.json());
    await db.prepare('UPDATE pairings SET status=? WHERE code=?').bind(status, terminal.code).run();
    const response = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', {
      headers: { authorization: `Bearer ${terminal.pollSecret}` },
    }), env);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'claim_unavailable' });
  }
});

void test('pending pairing polling has a durable bounded cadence and normalized 429 response', async () => {
  const app = await loadWorkerApp();
  const db = testDatabase();
  const env = { ...TEST_ENV, DB: db };
  const started = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant: 'tenant-cadence' }),
  }), env);
  const pairing = pairingResponse.parse(await started.json());
  const poll = () => app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', {
    headers: { authorization: `Bearer ${pairing.pollSecret}` },
  }), env);
  const first = await poll();
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { status: 'pending' });
  const rapid = await poll();
  assert.equal(rapid.status, 429);
  assert.equal(rapid.headers.get('retry-after'), '5');
  assert.deepEqual(await rapid.json(), { error: 'retry_later' });
  await db.prepare('UPDATE pairings SET last_polled_at=? WHERE code=?').bind('2026-01-01T00:00:00.000Z', pairing.code).run();
  const resumed = await poll();
  assert.equal(resumed.status, 200);
  assert.deepEqual(await resumed.json(), { status: 'pending' });
});

void test('claim persists only explicitly approved scopes and rejects broadening or unapproved bound scopes', async () => {
  const app = await loadWorkerApp();
  const db = testDatabase();
  const env = { ...TEST_ENV, DB: db };
  for (const permissions of [[], ['tenant:admin']]) {
    const rejected = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tenant: 'tenant-scopes', permissions, machineFingerprint: '1'.repeat(64),
        profileRevision: 'profile-scopes-v1', ownerActor: 'owner@example.com',
      }),
    }), env);
    assert.equal(rejected.status, 400);
    assert.equal(errorResponse.parse(await rejected.json()).error, 'invalid_request');
  }

  const started = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenant: 'tenant-scopes', permissions: ['pull-desired-state', 'report-status'] }),
  }), env);
  const pairing = pairingResponse.parse(await started.json());
  /** @param {string[]} approvedScopes */
  const approve = (approvedScopes) => app.fetch(new Request('https://app.install.doctor/api/devices/pair/approve', {
    method: 'POST', headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ code: pairing.code, approvedScopes }),
  }), env);
  const broadened = await approve(['pull-desired-state', 'report-status', 'tenant:admin']);
  assert.equal(broadened.status, 400);
  assert.deepEqual(await broadened.json(), { error: 'invalid_approved_scopes' });
  const narrowed = await approve(['report-status']);
  assert.equal(narrowed.status, 200);
  const claimed = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', {
    headers: { authorization: `Bearer ${pairing.pollSecret}` },
  }), env);
  assert.equal(claimed.status, 200);
  const credential = pairedCredentialResponse.parse(await claimed.json());
  const stored = await db.prepare('SELECT permissions FROM devices WHERE device_id=?').bind(credential.deviceId).first();
  assert.ok(stored);
  assert.equal(stored.permissions, '["report-status"]');
});

void test('unexpected claim database failures expose no internal detail', async () => {
  const app = await loadWorkerApp();
  const response = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', {
    headers: { authorization: 'Bearer aidp_private' },
  }), {
    ...TEST_ENV,
    DB: { prepare() { throw new Error('SECRET sqlite topology and raw query'); } },
  });
  assert.equal(response.status, 503);
  const raw = await response.text();
  assert.deepEqual(JSON.parse(raw), { error: 'claim_unavailable' });
  assert.doesNotMatch(raw, /SECRET|sqlite|query/i);
});

void test('owner-bound pairing context is private and cannot use legacy token approval', async () => {
  const app = await loadWorkerApp();
  const env = { ...TEST_ENV, DB: testDatabase() };
  const started = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tenant: 'owner-bound', label: 'workstation',
      permissions: ['pull-desired-state', 'report-status'],
      machineFingerprint: 'a'.repeat(64), profileRevision: 'sha256:profile-v7',
      ownerActor: 'owner@example.com',
    }),
  }), env);
  assert.equal(started.status, 201);
  const pairing = pairingResponse.parse(await started.json());
  const info = await app.fetch(new Request(`https://app.install.doctor/api/devices/pair/info?code=${pairing.code}`), env);
  assert.equal(info.status, 404);
  assert.deepEqual(await info.json(), { error: 'pairing_unavailable' });
  const unauthenticatedOwnerInfo = await app.fetch(
    new Request(`https://app.install.doctor/api/devices/pair/owner-info?code=${pairing.code}`), env,
  );
  assert.equal(unauthenticatedOwnerInfo.status, 401);
  assert.deepEqual(await unauthenticatedOwnerInfo.json(), { error: 'reauthentication_required' });

  const bypass = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/approve', {
    method: 'POST',
    headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ code: pairing.code }),
  }), env);
  assert.equal(bypass.status, 409);
  assert.equal(errorResponse.parse(await bypass.json()).error, 'owner_approval_required');
});

void test('privileged pairing derives tenant, profile, digest, and owner from server authority', async () => {
  const app = await loadWorkerApp();
  const db = testDatabase();
  const digest = '7'.repeat(64);
  const fingerprint = '8'.repeat(64);
  const profiles = [{ id: 'profile-authoritative', tenantId: 'tenant-authoritative', slug: 'authority-profile',
    revision: 'revision-authoritative', digest, visibility: 'public-bootstrap', enabled: true }];
  await db.prepare(`INSERT INTO tenant_owner_authority
    (authority_id, tenant_id, owner_actor_id, better_auth_user_id, authentication_actor, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?)`).bind('authority-control-test', 'tenant-authoritative', 'owner-authoritative',
      'user_authoritative', 'better-auth-user:user_authoritative', new Date().toISOString()).run();
  const env = { ...TEST_ENV, DB: db, DESKTOP_TOOLS_PUBLIC_PROFILES: profiles };

  const started = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      tenant: 'caller-substituted-tenant', label: 'privileged-host',
      permissions: ['pull-desired-state', 'authorize-privileged-run'], machineFingerprint: fingerprint,
      profileId: 'profile-authoritative', profileRevisionDigest: digest,
    }),
  }), env);
  assert.equal(started.status, 201, await started.clone().text());
  const pairing = pairingResponse.parse(await started.json());
  assert.equal(pairing.verifyUrl, `https://desktop.tools/pair?code=${pairing.code}`);
  assert.equal(pairing.tenant, 'tenant-authoritative');
  const stored = await db.prepare(`SELECT tenant, owner_actor, profile_id, profile_revision,
    profile_revision_digest, machine_fingerprint FROM pairings WHERE code=?`).bind(pairing.code).first();
  assert.deepEqual(stored, { tenant: 'tenant-authoritative', owner_actor: 'better-auth-user:user_authoritative',
    profile_id: 'profile-authoritative', profile_revision: digest,
    profile_revision_digest: digest, machine_fingerprint: fingerprint });

  const legacyApproval = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/approve', {
    method: 'POST', headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ code: pairing.code }),
  }), env);
  assert.equal(legacyApproval.status, 409);
  await db.prepare(`UPDATE pairings SET status='approved', approved_at=?, approved_scopes=permissions,
    decided_by=owner_actor WHERE code=?`).bind(new Date().toISOString(), pairing.code).run();
  const claimed = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/poll', { headers: {
    authorization: `Bearer ${pairing.pollSecret}`,
    'x-desktop-tools-tenant': 'tenant-authoritative',
    'x-desktop-tools-profile-revision': digest,
    'x-desktop-tools-device-fingerprint': fingerprint,
  } }), env);
  assert.equal(claimed.status, 200, await claimed.clone().text());
  const credential = pairedCredentialResponse.parse(await claimed.json());
  const device = await db.prepare(`SELECT tenant, profile_id, profile_revision_digest, machine_fingerprint,
    permissions FROM devices WHERE device_id=?`).bind(credential.deviceId).first();
  assert.deepEqual(device, { tenant: 'tenant-authoritative', profile_id: 'profile-authoritative',
    profile_revision_digest: digest, machine_fingerprint: fingerprint,
    permissions: '["pull-desired-state","authorize-privileged-run"]' });

  const noAuthority = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      tenant: 'tenant-without-authority', permissions: ['authorize-privileged-run'],
      machineFingerprint: fingerprint, profileId: 'missing-profile', profileRevisionDigest: digest,
    }),
  }), env);
  assert.equal(noAuthority.status, 503);
  assert.deepEqual(await noAuthority.json(), { error: 'privileged_pair_authority_unavailable' });

  const callerOwner = await app.fetch(new Request('https://app.install.doctor/api/devices/pair/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      permissions: ['authorize-privileged-run'], machineFingerprint: fingerprint,
      profileId: 'profile-authoritative', profileRevisionDigest: digest, ownerActor: 'attacker@example.com',
    }),
  }), env);
  assert.equal(callerOwner.status, 400);
  assert.equal(errorResponse.parse(await callerOwner.json()).error, 'invalid_request');
});

/** @param {import('node:test').TestContext} t */
function makeBootstrapRuntimeFixture(t, product = 'legacy-install-doctor') {
  const desktop = product === 'desktop-tools';
  const origin = desktop ? 'https://desktop.tools' : 'https://app.install.doctor';
  const engineFilename = desktop ? 'desktop-tools-engine.mjs' : 'install-doctor-engine.mjs';
  const signatureNamespace = desktop ? 'desktop.tools.release' : 'install.doctor.release';
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'install-doctor-bootstrap-test-'));
  const downloadRoot = path.join(fixtureRoot, 'downloads');
  const stageRoot = path.join(fixtureRoot, 'staging');
  const mockBin = path.join(fixtureRoot, 'bin');
  fs.mkdirSync(downloadRoot);
  fs.mkdirSync(stageRoot);
  fs.mkdirSync(mockBin);
  t.after(() => { fs.rmSync(fixtureRoot, { recursive: true, force: true }); });

  const privateKey = path.join(fixtureRoot, 'release-signing-key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'bootstrap-runtime-test', '-f', privateKey]);
  const publicKey = fs.readFileSync(`${privateKey}.pub`, 'utf8').trim();

  const curlMock = path.join(mockBin, 'curl');
  fs.writeFileSync(
    curlMock,
    `#!/usr/bin/env bash
set -euo pipefail
[ -z "\${MOCK_CURL_MARKER:-}" ] || : > "$MOCK_CURL_MARKER"
destination=''
previous=''
maximum=''
max_redirs=''
for argument in "$@"; do
  if [ "$previous" = '--output' ]; then destination="$argument"; fi
  if [ "$previous" = '--max-filesize' ]; then maximum="$argument"; fi
  if [ "$previous" = '--max-redirs' ]; then max_redirs="$argument"; fi
  previous="$argument"
done
[ -n "$destination" ] || exit 64
url="\${!#}"
[ -z "\${MOCK_CURL_LOG:-}" ] || printf '%s\n' "$url" >> "$MOCK_CURL_LOG"
case "$url" in
  ${origin}/releases/test/manifest) source="$MOCK_MANIFEST" ;;
  ${origin}/releases/test/manifest.sig) source="$MOCK_SIGNATURE" ;;
  ${origin}/releases/test/provision.sh) source="$MOCK_ARTIFACT" ;;
  ${origin}/releases/test/${engineFilename}) source="$MOCK_ENGINE" ;;
  ${origin}/releases/test/catalog.json) source="$MOCK_CATALOG" ;;
  ${origin}/releases/test/desktop-tools-supervisor.mjs) source="$MOCK_SUPERVISOR" ;;
  ${origin}/releases/test/desktop-tools-tools.tar.gz) source="$MOCK_TOOLS" ;;
  ${origin}/releases/test/release.sbom.json) source="$MOCK_SBOM" ;;
  ${origin}/releases/test/release.provenance.json) source="$MOCK_PROVENANCE" ;;
  ${origin}/releases/test/release.spdx.json) source="$MOCK_SPDX" ;;
  ${origin}/releases/test/release.exploitability.json) source="$MOCK_EXPLOITABILITY" ;;
  ${origin}/releases/test/THIRD_PARTY_LICENSES.txt) source="$MOCK_LICENSES" ;;
  ${origin}/releases/test/opencode.lock.json) source="$MOCK_OPENCODE_LOCK" ;;
  ${origin}/releases/test/broker-approval-signer-delegation.json) source="$MOCK_BROKER_APPROVAL_DELEGATION" ;;
  ${origin}/releases/test/opencode-macos-x64.zip) source="$MOCK_OPENCODE_MACOS_X64" ;;
  ${origin}/releases/test/opencode-macos-arm64.zip) source="$MOCK_OPENCODE_MACOS_ARM64" ;;
  ${origin}/releases/test/opencode-linux-x64.tar.gz) source="$MOCK_OPENCODE_LINUX_X64" ;;
  ${origin}/releases/test/opencode-linux-arm64.tar.gz) source="$MOCK_OPENCODE_LINUX_ARM64" ;;
  ${origin}/releases/test/node-macos-x64.tar.gz) source="$MOCK_RUNTIME_MACOS_X64" ;;
  ${origin}/releases/test/node-macos-arm64.tar.gz) source="$MOCK_RUNTIME_MACOS_ARM64" ;;
  ${origin}/releases/test/node-linux-x64.tar.gz) source="$MOCK_RUNTIME_LINUX_X64" ;;
  ${origin}/releases/test/node-linux-arm64.tar.gz) source="$MOCK_RUNTIME_LINUX_ARM64" ;;
  *) exit 65 ;;
esac
[ "$url" != "\${MOCK_REDIRECT_URL:-}" ] || { [ "$max_redirs" = 0 ] || exit 66; exit 47; }
if [ "$url" = "\${MOCK_OVERSIZE_URL:-}" ]; then
  [ -n "$maximum" ] && [ "$(wc -c < "$source" | tr -d '[:space:]')" -gt "$maximum" ] || exit 67
  exit 63
fi
if [ "$url" = "\${MOCK_TRUNCATE_URL:-}" ]; then
  head -c 1 "$source" > "$destination"
  exit 0
fi
/bin/cp "$source" "$destination"
`,
    { mode: 0o700 }
  );

  const unameMock = path.join(mockBin, 'uname');
  fs.writeFileSync(
    unameMock,
    `#!/usr/bin/env bash
set -euo pipefail
case "\${1:-}" in
  -s) printf '%s\\n' "\${MOCK_UNAME_S:-$(/usr/bin/uname -s)}" ;;
  -m) printf '%s\\n' "\${MOCK_UNAME_M:-$(/usr/bin/uname -m)}" ;;
  *) exit 64 ;;
esac
`,
    { mode: 0o700 }
  );

  const config = {
    product,
    manifestUrl: `${origin}/releases/test/manifest`,
    signatureUrl: `${origin}/releases/test/manifest.sig`,
    signerIdentity: desktop ? 'desktop-tools-test' : 'install-doctor-test',
    signerPublicKey: publicKey,
  };

  const createRelease = ({
    keyId = config.signerIdentity,
    releaseId = 'test',
    artifactUrl = `${origin}/releases/test/provision.sh`,
    catalogUrl = `${origin}/releases/test/catalog.json`,
    createdAt = Math.floor(Date.now() / 1000) - 60,
    expiresAt = Math.floor(Date.now() / 1000) + 600,
    artifactBody = '#!/usr/bin/env bash\nset -euo pipefail\n',
    engineBody = '#!/usr/bin/env node\nprocess.exit(0)\n',
    catalogBody = '[{"name":"fixture"}]\n',
    brokerApprovalDelegationUrl = `${origin}/releases/test/broker-approval-signer-delegation.json`,
    brokerApprovalMinimumRevocationEpoch = /** @type {number | string} */ (7),
  } = {}) => {
    const artifact = path.join(downloadRoot, `provision-${crypto.randomUUID()}.sh`);
    const manifest = path.join(downloadRoot, `manifest-${crypto.randomUUID()}`);
    const engine = path.join(downloadRoot, `engine-${crypto.randomUUID()}.mjs`);
    const catalog = path.join(downloadRoot, `catalog-${crypto.randomUUID()}.json`);
    const launcher = path.join(downloadRoot, `start-${crypto.randomUUID()}`);
    const runtimes = Object.fromEntries(['macos-x64', 'macos-arm64', 'linux-x64', 'linux-arm64'].map((platform) => {
      const runtime = path.join(downloadRoot, `node-${platform}-${crypto.randomUUID()}.tar.gz`);
      fs.writeFileSync(runtime, `fixture Node 24.11.0 runtime for ${platform}\n`, { mode: 0o600 });
      return [platform, runtime];
    }));
    const opencode = Object.fromEntries(['macos-x64', 'macos-arm64', 'linux-x64', 'linux-arm64'].map((platform) => {
      const archive = path.join(downloadRoot, `opencode-${platform}-${crypto.randomUUID()}.tar.gz`);
      fs.writeFileSync(archive, `fixture OpenCode 2.2.5 runtime for ${platform}\n`, { mode: 0o600 });
      return [platform, archive];
    }));
    const closure = {
      supervisor: path.join(downloadRoot, `supervisor-${crypto.randomUUID()}.mjs`),
      tools: path.join(downloadRoot, `tools-${crypto.randomUUID()}.tar.gz`),
      sbom: path.join(downloadRoot, `sbom-${crypto.randomUUID()}.json`),
      provenance: path.join(downloadRoot, `provenance-${crypto.randomUUID()}.json`),
      spdx: path.join(downloadRoot, `spdx-${crypto.randomUUID()}.json`),
      exploitability: path.join(downloadRoot, `exploitability-${crypto.randomUUID()}.json`),
      licenses: path.join(downloadRoot, `licenses-${crypto.randomUUID()}.txt`),
      opencodeLock: path.join(downloadRoot, `opencode-lock-${crypto.randomUUID()}.json`),
      brokerApprovalDelegation: path.join(downloadRoot, `broker-approval-delegation-${crypto.randomUUID()}.json`),
      debianInRelease: path.join(downloadRoot, `debian-inrelease-${crypto.randomUUID()}`),
      debianKeyring: path.join(downloadRoot, `debian-keyring-${crypto.randomUUID()}.gpg`),
      debianPackages: path.join(downloadRoot, `debian-packages-${crypto.randomUUID()}.xz`),
      debianTree: path.join(downloadRoot, `tree-${crypto.randomUUID()}.deb`),
    };
    fs.writeFileSync(closure.supervisor, '#!/usr/bin/env node\nprocess.exit(0)\n');
    fs.writeFileSync(closure.tools, 'fixture typed tools archive\n');
    fs.writeFileSync(closure.sbom, '{"bomFormat":"CycloneDX","specVersion":"1.6"}\n');
    fs.writeFileSync(closure.provenance, '{"_type":"https://in-toto.io/Statement/v1"}\n');
    fs.writeFileSync(closure.spdx, '{"@context":"https://spdx.org/rdf/3.0.1/spdx-context.jsonld","@graph":[]}\n');
    fs.writeFileSync(closure.exploitability, '{"schemaVersion":1,"kind":"desktop-tools-release-exploitability"}\n');
    fs.writeFileSync(closure.licenses, 'OpenCode — MIT\nDesktop Tools — MIT\n');
    fs.writeFileSync(closure.opencodeLock, '{"schemaVersion":1,"version":"2.2.5"}\n');
    fs.writeFileSync(closure.brokerApprovalDelegation, '{"schemaVersion":1,"fixture":true}\n');
    fs.writeFileSync(closure.debianInRelease, 'signed Debian bookworm InRelease\n');
    fs.writeFileSync(closure.debianKeyring, 'pinned Debian archive keyring\n');
    fs.writeFileSync(closure.debianPackages, 'signed Debian Packages.xz\n');
    fs.writeFileSync(closure.debianTree, 'tree Debian package\n');
    const body = artifactBody;
    fs.writeFileSync(artifact, body, { mode: 0o700 });
    fs.writeFileSync(engine, engineBody, { mode: 0o700 });
    fs.writeFileSync(catalog, catalogBody, { mode: 0o600 });
    const launcherBody = '#!/usr/bin/env bash\nexit 0\n';
    fs.writeFileSync(launcher, launcherBody, { mode: 0o700 });
    const digest = crypto.createHash('sha256').update(body).digest('hex');
    const engineDigest = crypto.createHash('sha256').update(engineBody).digest('hex');
    const catalogDigest = crypto.createHash('sha256').update(catalogBody).digest('hex');
    const manifestBody = [
      `schema_version=${String(desktop ? 10 : 5)}`,
      ...(desktop ? ['product_id=desktop-tools'] : []),
      `release_id=${releaseId}`,
      `source_commit=${'a'.repeat(40)}`,
      `created_at=${String(createdAt)}`,
      `expires_at=${String(expiresAt)}`,
      `key_id=${keyId}`,
      `artifact_url=${artifactUrl}`,
      `artifact_sha256=${digest}`,
      `artifact_size=${String(Buffer.byteLength(body))}`,
      `engine_url=${origin}/releases/test/${engineFilename}`,
      `engine_sha256=${engineDigest}`,
      `engine_size=${String(Buffer.byteLength(engineBody))}`,
      `catalog_url=${catalogUrl}`,
      `catalog_sha256=${catalogDigest}`,
      `catalog_size=${String(Buffer.byteLength(catalogBody))}`,
      `launcher_url=${origin}/releases/${releaseId}/start`,
      `launcher_sha256=${crypto.createHash('sha256').update(launcherBody).digest('hex')}`,
      `launcher_size=${String(Buffer.byteLength(launcherBody))}`,
      'engine_node_min=22',
      'runtime_node_version=24.11.0',
      ...(desktop ? [
        'opencode_version=2.2.5',
        `broker_approval_minimum_revocation_epoch=${String(brokerApprovalMinimumRevocationEpoch)}`,
        `broker_approval_delegation_url=${brokerApprovalDelegationUrl}`,
        `broker_approval_delegation_sha256=${crypto.createHash('sha256').update(fs.readFileSync(closure.brokerApprovalDelegation)).digest('hex')}`,
        `broker_approval_delegation_size=${String(fs.statSync(closure.brokerApprovalDelegation).size)}`,
        ...[
          ['supervisor', 'desktop-tools-supervisor.mjs', closure.supervisor],
          ['tools', 'desktop-tools-tools.tar.gz', closure.tools],
          ['sbom', 'release.sbom.json', closure.sbom],
          ['provenance', 'release.provenance.json', closure.provenance],
          ['spdx', 'release.spdx.json', closure.spdx],
          ['exploitability', 'release.exploitability.json', closure.exploitability],
          ['licenses', 'THIRD_PARTY_LICENSES.txt', closure.licenses],
          ['opencode_lock', 'opencode.lock.json', closure.opencodeLock],
          ['debian_inrelease', 'debian-bookworm-inrelease', closure.debianInRelease],
          ['debian_keyring', 'debian-bookworm-archive-keyring.gpg', closure.debianKeyring],
          ['debian_packages', 'debian-bookworm-main-amd64-Packages.xz', closure.debianPackages],
          ['debian_tree', 'tree_2.1.0-1_amd64.deb', closure.debianTree],
        ].flatMap(([prefix, filename, file]) => {
          assert.ok(file);
          const bytes = fs.readFileSync(file);
          return [`${String(prefix)}_url=${origin}/releases/test/${String(filename)}`, `${String(prefix)}_sha256=${crypto.createHash('sha256').update(bytes).digest('hex')}`, `${String(prefix)}_size=${String(bytes.byteLength)}`];
        }),
        ...['macos-x64', 'macos-arm64', 'linux-x64', 'linux-arm64'].flatMap(platform => {
          const key = platform.replaceAll('-', '_');
          const archive = opencode[platform];
          assert.ok(archive);
          const bytes = fs.readFileSync(archive);
          const extension = platform.startsWith('macos-') ? 'zip' : 'tar.gz';
          return [`opencode_${key}_url=${origin}/releases/test/opencode-${platform}.${extension}`, `opencode_${key}_sha256=${crypto.createHash('sha256').update(bytes).digest('hex')}`, `opencode_${key}_size=${String(bytes.byteLength)}`];
        }),
      ] : []),
      ...['macos-x64', 'macos-arm64', 'linux-x64', 'linux-arm64'].flatMap((platform) => {
        const key = platform.replaceAll('-', '_');
        const runtime = runtimes[platform];
        assert.ok(runtime);
        const runtimeBody = fs.readFileSync(runtime);
        return [
          `runtime_${key}_url=${origin}/releases/test/node-${platform}.tar.gz`,
          `runtime_${key}_sha256=${crypto.createHash('sha256').update(runtimeBody).digest('hex')}`,
          `runtime_${key}_size=${String(runtimeBody.byteLength)}`,
        ];
      }),
      '',
    ].join('\n');
    fs.writeFileSync(manifest, manifestBody);
    execFileSync('ssh-keygen', ['-Y', 'sign', '-q', '-f', privateKey, '-n', signatureNamespace, manifest]);
    return { artifact, engine, catalog, launcher, runtimes, opencode, closure, manifest, signature: `${manifest}.sig` };
  };

  /** @param {string} script @param {ReturnType<typeof createRelease>} release @param {NodeJS.ProcessEnv} [extraEnv] */
  const run = (script, release, extraEnv = {}) =>
    spawnSync('bash', [], {
      input: script,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${mockBin}:${process.env.PATH ?? ''}`,
        TMPDIR: stageRoot,
        HEADLESS_INSTALL: '1',
        MOCK_MANIFEST: release.manifest,
        MOCK_SIGNATURE: release.signature,
        MOCK_ARTIFACT: release.artifact,
        MOCK_ENGINE: release.engine,
        MOCK_CATALOG: release.catalog,
        MOCK_SUPERVISOR: release.closure.supervisor,
        MOCK_TOOLS: release.closure.tools,
        MOCK_SBOM: release.closure.sbom,
        MOCK_PROVENANCE: release.closure.provenance,
        MOCK_SPDX: release.closure.spdx,
        MOCK_EXPLOITABILITY: release.closure.exploitability,
        MOCK_LICENSES: release.closure.licenses,
        MOCK_OPENCODE_LOCK: release.closure.opencodeLock,
        MOCK_BROKER_APPROVAL_DELEGATION: release.closure.brokerApprovalDelegation,
        MOCK_OPENCODE_MACOS_X64: release.opencode['macos-x64'] ?? '',
        MOCK_OPENCODE_MACOS_ARM64: release.opencode['macos-arm64'] ?? '',
        MOCK_OPENCODE_LINUX_X64: release.opencode['linux-x64'] ?? '',
        MOCK_OPENCODE_LINUX_ARM64: release.opencode['linux-arm64'] ?? '',
        MOCK_RUNTIME_MACOS_X64: release.runtimes['macos-x64'],
        MOCK_RUNTIME_MACOS_ARM64: release.runtimes['macos-arm64'],
        MOCK_RUNTIME_LINUX_X64: release.runtimes['linux-x64'],
        MOCK_RUNTIME_LINUX_ARM64: release.runtimes['linux-arm64'],
        ...extraEnv,
      },
    });

  const assertStageClean = () => { assert.deepEqual(fs.readdirSync(stageRoot), [], 'private stage is removed'); };
  return { config, createRelease, run, assertStageClean, mockBin };
}

void test('public product status is generated from evidence-backed Desktop Tools truth', async () => {
  const app = await loadWorkerApp();
  const response = await app.fetch(
    new Request('https://app.install.doctor/api/v1/product-status'),
    TEST_ENV
  );
  assert.equal(response.status, 200);
  const body = z.looseObject({
    product: z.string(),
    capabilities: z.array(z.looseObject({ id: z.string(), status: z.string() })),
    migrations: z.array(z.looseObject({ legacy: z.string(), canonical: z.string() })),
  }).parse(await response.json());
  assert.equal(body.product, 'Desktop Tools');
  assert.equal(
    body.capabilities.find(item => item.id === 'device-authorization')?.status,
    'implemented-unverified'
  );
  assert.equal(
    body.migrations.find(item => item.legacy === 'app.install.doctor')?.canonical,
    'desktop.tools'
  );
  assert.equal(JSON.stringify(body).includes('verified-live'), false);
});

void test('Desktop Tools wildcard profile routing is isolated and unknown profiles fail closed', async () => {
  const app = await loadWorkerApp();
  const response = await app.fetch(new Request('https://example.desktop.tools/'), TEST_ENV);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'profile_unavailable' });

  const apex = await app.fetch(new Request('https://desktop.tools/health'), TEST_ENV);
  assert.equal(apex.status, 200);
  const reserved = await app.fetch(new Request('https://api.desktop.tools/health'), TEST_ENV);
  assert.equal(reserved.status, 200);
  const nested = await app.fetch(new Request('https://nested.example.desktop.tools/'), TEST_ENV);
  assert.equal(nested.status, 400);
  const unrelatedPath = await app.fetch(new Request('https://example.desktop.tools/api'), TEST_ENV);
  assert.equal(unrelatedPath.status, 404);
  assert.deepEqual(await unrelatedPath.json(), { error: 'profile_route_not_found' });
});

void test('public profile descriptor is bounded, cache-controlled, and contains no authority', async () => {
  const app = await loadWorkerApp();
  const profile = {
    id: 'profile-example', tenantId: 'tenant-private', slug: 'example', revision: 'revision-7',
    digest: 'c'.repeat(64), visibility: 'public-bootstrap', enabled: true
  };
  const response = await app.fetch(
    new Request('https://example.desktop.tools/.well-known/desktop-tools-profile.json'),
    { ...TEST_ENV, DESKTOP_TOOLS_PUBLIC_PROFILES: [profile] }
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60, s-maxage=300, stale-if-error=60');
  assert.equal(response.headers.get('etag'), `\"${profile.digest}\"`);
  const text = await response.text();
  assert.deepEqual(JSON.parse(text), {
    schemaVersion: 1,
    profile: { id: profile.id, slug: profile.slug, revision: profile.revision, digest: profile.digest }
  });
  for (const forbidden of ['tenant-private', 'credential', 'secret', 'token', 'permission', 'enrollment']) {
    assert.equal(text.toLowerCase().includes(forbidden), false);
  }

  for (const unavailable of [
    [],
    [{ ...profile, enabled: false }],
    [{ ...profile, visibility: 'private' }]
  ]) {
    const denied = await app.fetch(
      new Request('https://example.desktop.tools/.well-known/desktop-tools-profile.json'),
      { ...TEST_ENV, DESKTOP_TOOLS_PUBLIC_PROFILES: unavailable }
    );
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: 'profile_unavailable' });
  }
});

void test('public profile root resolves its immutable profile before the signed release and has no fallback', async () => {
  const app = await loadWorkerApp();
  const profile = {
    id: 'profile-example', tenantId: 'tenant-private', slug: 'example', revision: 'revision-7',
    digest: 'c'.repeat(64), visibility: 'public-bootstrap', enabled: true
  };
  const response = await app.fetch(new Request('https://example.desktop.tools/'), {
    ...TEST_ENV,
    DESKTOP_TOOLS_PUBLIC_PROFILES: [profile],
    RELEASES: undefined,
    RELEASE_CHANNELS: undefined,
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), {
    error: 'release_channel_unavailable',
    detail: 'The signed stable release channel is unavailable or invalid; no mutable fallback is permitted.'
  });
});

void test('Control Plane Phase 1: PIA endpoints (/api/v1/intent/* and /api/v1/easter-eggs/oracle)', async () => {
  const app = await loadWorkerApp();

  // 1. POST /api/v1/intent/telemetry
  const telRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/intent/telemetry', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        terminalBuffer: 'chezmoi apply',
        interArrivalsMs: [80, 95, 110, 90, 85],
        machineRole: 'workstation',
        recentCommands: ['chezmoi diff', 'git status'],
      }),
    }),
    TEST_ENV
  );
  assert.equal(telRes.status, 200);
  assert.ok(telRes.headers.get('x-intent-entropy'));
  assert.equal(telRes.headers.get('x-predicted-intent'), 'SYNC_CHEZMOI');
  const telJson = z.looseObject({ primaryIntent: z.string(), confidence: z.number() }).parse(await telRes.json());
  assert.equal(telJson.primaryIntent, 'SYNC_CHEZMOI');
  assert.ok(telJson.confidence > 0.4);

  // 2. POST /api/v1/intent/speculate
  const specRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/intent/speculate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        tenantId: 'tenant-alpha',
        machineId: 'ubuntu-megabyte-space',
        intent: 'SYNC_CHEZMOI',
        entropy: 0.75,
      }),
    }),
    TEST_ENV
  );
  assert.equal(specRes.status, 200);
  const branch = z.looseObject({ branchId: z.string(), intent: z.string() }).parse(await specRes.json());
  assert.ok(branch.branchId.startsWith('spec_'));
  assert.equal(branch.intent, 'SYNC_CHEZMOI');

  // 3. POST /api/v1/intent/collapse
  const colRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/intent/collapse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        branch,
        voucher: {
          branchId: branch.branchId,
          intent: 'SYNC_CHEZMOI',
          actionDigest: 'sha256-verified',
          clientTimestamp: new Date().toISOString(),
        },
      }),
    }),
    TEST_ENV
  );
  assert.equal(colRes.status, 200);
  const collapsed = z.looseObject({ status: z.string(), perceivedLatencyMicros: z.number(), auditSignature: z.string() }).parse(await colRes.json());
  assert.equal(collapsed.status, 'collapsed');
  assert.equal(collapsed.perceivedLatencyMicros, 0);
  assert.ok(collapsed.auditSignature.startsWith('ed25519_sig_'));

  // 4. POST /api/v1/easter-eggs/oracle (SECRET_CODE + HARMONIC_FIBONACCI + ASTRAL_404)
  const eggRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/easter-eggs/oracle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'SECRET_CODE',
        payload: 'xyzzy',
      }),
    }),
    TEST_ENV
  );
  assert.equal(eggRes.status, 200);
  assert.equal(eggRes.headers.get('x-easter-egg-unlocked'), 'xyzzy-1989');
  const eggJson = oracleResponse.parse(await eggRes.json());
  assert.equal(eggJson.unlocked, true);
  assert.equal(eggJson.codeName, 'COLOSSAL_CAVE_PORTAL');

  const fibRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/easter-eggs/oracle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'HARMONIC_FIBONACCI',
        intervalsMs: [10, 10, 20, 30, 50, 80],
      }),
    }),
    TEST_ENV
  );
  assert.equal(fibRes.status, 200);
  const fibJson = oracleResponse.parse(await fibRes.json());
  assert.equal(fibJson.unlocked, true);
  assert.equal(fibJson.codeName, 'FIBONACCI_HARMONIC_RESONANCE');

  const astralRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/easter-eggs/oracle', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        kind: 'ASTRAL_404',
      }),
    }),
    TEST_ENV
  );
  assert.equal(astralRes.status, 200);
  const astralJson = oracleResponse.parse(await astralRes.json());
  assert.equal(astralJson.unlocked, true);
  assert.equal(astralJson.codeName, 'ASTRAL_PLANE_DUNGEON');
});

void test('Control Plane Phase 1: OpenAPI 3.1 schema (/api/v1/openapi.json) covers 100% of /api/v1/* routes and interactive docs (/api/v1/docs)', async () => {
  const app = await loadWorkerApp();

  const oaRes = await app.fetch(new Request('https://app.install.doctor/api/v1/openapi.json'), TEST_ENV);
  assert.equal(oaRes.status, 200);
  const spec = z.looseObject({
    openapi: z.string(),
    components: z.looseObject({ securitySchemes: z.record(z.string(), z.unknown()) }),
    paths: z.record(z.string(), z.record(z.string(), z.unknown())),
  }).parse(await oaRes.json());
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.components.securitySchemes.bearerAdmin);
  assert.ok(spec.components.securitySchemes.bearerDevice);

  // Extract all /api/v1/* routes from src/index.ts and verify 100% coverage in OpenAPI 3.1 spec
  const srcIndex = fs.readFileSync(path.resolve(__dirname, '../src/index.ts'), 'utf8');
  const v1RouteRegex = /app\.(get|post|put|delete)\(\s*['"](\/api\/v1\/[^'"]+)['"]/g;
  let match;
  const discoveredV1Routes = [];
  while ((match = v1RouteRegex.exec(srcIndex)) !== null) {
    const [, method, routePath] = match;
    assert.ok(method && routePath);
    discoveredV1Routes.push({ method, routePath });
    const documentedPath = spec.paths[routePath];
    assert.ok(documentedPath, `OpenAPI 3.1 spec must document path ${routePath}`);
    assert.ok(documentedPath[method], `OpenAPI 3.1 spec must document ${method.toUpperCase()} ${routePath}`);
  }
  assert.ok(discoveredV1Routes.length >= 9, 'Must discover all /api/v1/* routes');
  assert.ok(spec.paths['/start']);

  const docRes = await app.fetch(new Request('https://app.install.doctor/api/v1/docs'), TEST_ENV);
  assert.equal(docRes.status, 200);
  const html = await docRes.text();
  assert.ok(html.includes('OpenAPI 3.1'));
  assert.ok(!html.includes('.innerHTML'));
  assert.ok(docRes.headers.get('content-security-policy')?.includes("require-trusted-types-for 'script'"));
});

void test('Control Plane Phase 1: GitHub discovery, truthful unsupported mutations & Universal /start', async () => {
  const app = await loadWorkerApp();

  // Scan repos
  const scanRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/github/repos/scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ owner: 'heymegabyte', namespace: 'megabyte.space', detectedHostname: 'ubuntu' }),
    }),
    TEST_ENV
  );
  assert.equal(scanRes.status, 200);
  const scanJson = z.looseObject({ defaultMasterRepo: z.string(), suggestedHostRepo: z.string() }).parse(await scanRes.json());
  assert.equal(scanJson.defaultMasterRepo, 'heymegabyte/install.doctor');
  assert.equal(scanJson.suggestedHostRepo, 'ubuntu.megabyte.space');

  // Host-repo ensure is not provider-backed yet. It must never claim a repository exists.
  const ensRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/github/host-repo/ensure', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ owner: 'heymegabyte', hostname: 'ubuntu', namespace: 'megabyte.space' }),
    }),
    TEST_ENV
  );
  assert.equal(ensRes.status, 501);
  const ensJson = z.looseObject({ error: z.string(), status: z.string(), repoFullName: z.string() }).parse(await ensRes.json());
  assert.equal(ensJson.error, 'github_reconciliation_not_configured');
  assert.equal(ensJson.status, 'unsupported');
  assert.equal(ensJson.repoFullName, 'heymegabyte/ubuntu.megabyte.space');

  // Ensure host repo fallback when namespace is absent
  const ensFallbackRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/github/host-repo/ensure', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ owner: 'heymegabyte', hostname: 'ephemeral-node' }),
    }),
    TEST_ENV
  );
  assert.equal(ensFallbackRes.status, 501);
  const ensFallback = z.looseObject({ fqdn: z.string(), repoFullName: z.string() }).parse(await ensFallbackRes.json());
  assert.equal(ensFallback.fqdn, 'ephemeral-node');
  assert.equal(ensFallback.repoFullName, 'heymegabyte/ephemeral-node');

  // API-key persistence is not implemented. Authentication is required, then the route is truthful.
  const mintUnauth = await app.fetch(
    new Request('https://app.install.doctor/api/v1/keys/mint', { method: 'POST' }),
    TEST_ENV
  );
  assert.equal(mintUnauth.status, 401);

  const mintAuth = await app.fetch(
    new Request('https://app.install.doctor/api/v1/keys/mint', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ tenant: '_default', label: 'ci-runner-key', namespace: 'megabyte.space' }),
    }),
    TEST_ENV
  );
  assert.equal(mintAuth.status, 501);
  const mintJson = z.looseObject({ error: z.string(), status: z.string() }).parse(await mintAuth.json());
  assert.equal(mintJson.error, 'api_key_provisioning_not_configured');
  assert.equal(mintJson.status, 'unsupported');
  assert.equal('apiKey' in mintJson, false);

  // GET /start universal bootstrap
  const startRes = await app.fetch(new Request('https://app.install.doctor/start'), TEST_ENV);
  assert.equal(startRes.status, 503);
  assert.equal(errorResponse.parse(await startRes.json()).error, 'release_channel_unavailable');
});

void test('Control Plane /start fails closed when the activated release channel is not configured', async () => {
  const app = await loadWorkerApp();
  const response = await app.fetch(new Request('https://app.install.doctor/start'), {
    ...TEST_ENV,
    RELEASES: undefined,
  });
  assert.equal(response.status, 503);
  assert.equal(errorResponse.parse(await response.json()).error, 'release_channel_unavailable');
  const injectedKey = await app.fetch(new Request('https://app.install.doctor/start'), {
    ...TEST_ENV,
    INSTALL_DOCTOR_RELEASE_SIGNER_KEY: 'ssh-ed25519 attacker-controlled-key',
  });
  assert.equal(injectedKey.status, 503, 'deployment bindings cannot inject a release trust anchor');
  assert.equal(errorResponse.parse(await injectedKey.json()).error, 'release_channel_unavailable');
});

void test('Control Plane /start resolves only a digest-bound CAS channel before consulting pinned trust', async () => {
  const app = await loadWorkerApp();
  const now = Math.floor(Date.now() / 1000);
  const manifest = new TextEncoder().encode([
    'schema_version=5', 'release_id=release-1', `source_commit=${'a'.repeat(40)}`,
    `created_at=${String(now - 60)}`, `expires_at=${String(now + 86_400)}`, 'key_id=not-source-pinned', '',
  ].join('\n'));
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', manifest)).toString('hex');
  const pointer = new TextEncoder().encode(JSON.stringify({
    schemaVersion: 1,
    channel: 'stable',
    generation: 1,
    kind: 'promote',
    releaseId: 'release-1',
    signerId: 'not-source-pinned',
    manifestSha256: digest,
    activatedAt: '2026-11-06T12:00:00.000Z',
    activationId: '8dc2b35c-58d6-4de8-8237-d93833f66075',
    previous: null,
    rollbackOfActivationId: null,
  }));
  /** @type {string[]} */
  const requested = [];
  const RELEASE_CHANNELS = { get(/** @type {string} */ key) {
    requested.push(key);
    const bytes = key === 'bootstrap/channels/stable.json' ? pointer : null;
    return Promise.resolve(bytes ? { body: new Blob([bytes]).stream(), size: bytes.byteLength } : null);
  } };
  const RELEASES = { get(/** @type {string} */ key) {
    requested.push(key);
    const bytes = key === 'bootstrap/release-1/manifest' ? manifest : null;
    return Promise.resolve(bytes ? { body: new Blob([bytes]).stream(), size: bytes.byteLength } : null);
  } };
  const response = await app.fetch(new Request('https://app.install.doctor/start'), { ...TEST_ENV, RELEASES, RELEASE_CHANNELS });
  assert.equal(response.status, 503);
  assert.equal(errorResponse.parse(await response.json()).error, 'release_trust_not_configured');
  assert.deepEqual(requested, ['bootstrap/channels/stable.json', 'bootstrap/release-1/manifest']);

  const tampered = await app.fetch(new Request('https://app.install.doctor/start'), {
    ...TEST_ENV,
    RELEASE_CHANNELS,
    RELEASES: { get(/** @type {string} */ key) {
      const bytes = key === 'bootstrap/release-1/manifest' ? new TextEncoder().encode('tampered') : null;
      return Promise.resolve(bytes ? { body: new Blob([bytes]).stream(), size: bytes.byteLength } : null);
    } },
  });
  assert.equal(tampered.status, 503);
  assert.equal(errorResponse.parse(await tampered.json()).error, 'release_channel_unavailable');

  const expiredManifest = new TextEncoder().encode([
    'schema_version=5', 'release_id=release-1', `source_commit=${'a'.repeat(40)}`,
    `created_at=${String(now - 86_400)}`, `expires_at=${String(now - 1)}`, 'key_id=not-source-pinned', '',
  ].join('\n'));
  const expiredDigest = Buffer.from(await crypto.subtle.digest('SHA-256', expiredManifest)).toString('hex');
  const expiredPointer = new TextEncoder().encode(JSON.stringify({
    ...JSON.parse(new TextDecoder().decode(pointer)), manifestSha256: expiredDigest,
  }));
  const expired = await app.fetch(new Request('https://app.install.doctor/start'), {
    ...TEST_ENV,
    RELEASE_CHANNELS: { get() { return Promise.resolve({ body: new Blob([expiredPointer]).stream(), size: expiredPointer.byteLength }); } },
    RELEASES: { get() { return Promise.resolve({ body: new Blob([expiredManifest]).stream(), size: expiredManifest.byteLength }); } },
  });
  assert.equal(expired.status, 503);
  assert.equal(errorResponse.parse(await expired.json()).error, 'release_channel_unavailable');
});

void test('Control Plane landing page advertises only the canonical signed bootstrap command', async () => {
  const app = await loadWorkerApp();
  const response = await app.fetch(new Request('https://app.install.doctor/'), TEST_ENV);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes('curl -fsSL https://app.install.doctor/start | bash'));
  assert.equal(html.includes('&lt;(curl'), false);
  assert.equal(html.includes('https://install.doctor/start'), false);
});

void test('Control Plane serves immutable release bytes from the exact release object key', async () => {
  const app = await loadWorkerApp();
  /** @type {string[]} */
  const requestedKeys = [];
  const bodies = new Map([
    ['bootstrap/2026.11.05-a1/manifest', new Uint8Array([0, 10, 13, 255, 65])],
    ['bootstrap/2026.11.05-a1/manifest.sig', new Uint8Array([83, 83, 72, 83, 73, 71])],
    ['bootstrap/2026.11.05-a1/provision.sh', new TextEncoder().encode('#!/bin/sh\nexit 0\n')],
    ['bootstrap/2026.11.05-a1/install-doctor-engine.mjs', new TextEncoder().encode('#!/usr/bin/env node\n')],
    ['bootstrap/2026.11.05-a1/catalog.json', new TextEncoder().encode('[]\n')],
    ['bootstrap/2026.11.05-a1/start', new TextEncoder().encode('#!/usr/bin/env bash\nexit 0\n')],
    ...['macos-x64', 'macos-arm64', 'linux-x64', 'linux-arm64'].map((platform) => /** @type {const} */ ([
      `bootstrap/2026.11.05-a1/node-${platform}.tar.gz`, new TextEncoder().encode(`runtime-${platform}`),
    ])),
  ]);
  const RELEASES = {
    get(/** @type {string} */ key) {
      requestedKeys.push(key);
      const body = bodies.get(key);
      return Promise.resolve(body ? { body: new Blob([body]).stream(), size: body.byteLength } : null);
    },
  };

  for (const [file, expectedContentType] of [
    ['manifest', 'application/vnd.install-doctor.release-manifest'],
    ['manifest.sig', 'application/octet-stream'],
    ['provision.sh', 'text/x-shellscript; charset=utf-8'],
    ['install-doctor-engine.mjs', 'text/javascript; charset=utf-8'],
    ['catalog.json', 'application/json; charset=utf-8'],
    ['start', 'text/x-shellscript; charset=utf-8'],
    ['node-macos-x64.tar.gz', 'application/gzip'],
    ['node-macos-arm64.tar.gz', 'application/gzip'],
    ['node-linux-x64.tar.gz', 'application/gzip'],
    ['node-linux-arm64.tar.gz', 'application/gzip'],
  ]) {
    const response = await app.fetch(
      new Request(`https://app.install.doctor/releases/2026.11.05-a1/${String(file)}`),
      { ...TEST_ENV, RELEASES },
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), expectedContentType);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=31536000, immutable, no-transform');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bodies.get(`bootstrap/2026.11.05-a1/${String(file)}`));
  }
  assert.deepEqual(requestedKeys, [
    'bootstrap/2026.11.05-a1/manifest',
    'bootstrap/2026.11.05-a1/manifest.sig',
    'bootstrap/2026.11.05-a1/provision.sh',
    'bootstrap/2026.11.05-a1/install-doctor-engine.mjs',
    'bootstrap/2026.11.05-a1/catalog.json',
    'bootstrap/2026.11.05-a1/start',
    'bootstrap/2026.11.05-a1/node-macos-x64.tar.gz',
    'bootstrap/2026.11.05-a1/node-macos-arm64.tar.gz',
    'bootstrap/2026.11.05-a1/node-linux-x64.tar.gz',
    'bootstrap/2026.11.05-a1/node-linux-arm64.tar.gz',
  ]);
});

void test('Control Plane release serving fails closed for unavailable storage, missing objects, and invalid paths', async () => {
  const app = await loadWorkerApp();
  const withoutBinding = await app.fetch(
    new Request('https://app.install.doctor/releases/release-1/manifest'),
    TEST_ENV,
  );
  assert.equal(withoutBinding.status, 503);
  assert.equal(errorResponse.parse(await withoutBinding.json()).error, 'release_storage_not_configured');

  /** @type {string[]} */
  const requestedKeys = [];
  const RELEASES = { get(/** @type {string} */ key) { requestedKeys.push(key); return Promise.resolve(null); } };
  const missing = await app.fetch(
    new Request('https://app.install.doctor/releases/release-1/manifest'),
    { ...TEST_ENV, RELEASES },
  );
  assert.equal(missing.status, 404);
  assert.equal(errorResponse.parse(await missing.json()).error, 'release_not_found');
  assert.deepEqual(requestedKeys, ['bootstrap/release-1/manifest']);

  for (const pathname of [
    '/releases/UPPERCASE/manifest',
    '/releases/-leading-hyphen/manifest',
    `/releases/${'a'.repeat(129)}/manifest`,
    '/releases/release-1/latest',
    '/releases/release-1/manifest/extra',
    '/releases/release%2Fescape/manifest',
  ]) {
    const response = await app.fetch(new Request(`https://app.install.doctor${pathname}`), { ...TEST_ENV, RELEASES });
    assert.equal(response.status, 404, pathname);
  }
  assert.deepEqual(requestedKeys, ['bootstrap/release-1/manifest'], 'invalid paths never reach object storage');
});

void test('Release evidence stays apex-only and keeps storage failure responses', async () => {
  const app = await loadWorkerApp();
  const pathname = '/api/releases/release-1/evidence';
  /** @type {string[]} */
  const requestedKeys = [];
  const RELEASES = {
    get(/** @type {string} */ key) {
      requestedKeys.push(key);
      return Promise.resolve(null);
    },
  };
  const legacy = await app.fetch(new Request(`https://app.install.doctor${pathname}`), { ...TEST_ENV, RELEASES });
  assert.equal(legacy.status, 404);
  assert.deepEqual(requestedKeys, []);

  const unavailable = await app.fetch(new Request(`https://desktop.tools${pathname}`), TEST_ENV);
  assert.equal(unavailable.status, 503);
  assert.equal(errorResponse.parse(await unavailable.json()).error, 'release_evidence_unavailable');

  const missing = await app.fetch(new Request(`https://desktop.tools${pathname}`), { ...TEST_ENV, RELEASES });
  assert.equal(missing.status, 404);
  assert.equal(errorResponse.parse(await missing.json()).error, 'release_not_found');
  assert.deepEqual(requestedKeys, ['desktop-tools/bootstrap/release-1/manifest']);
});

void test('Rendered /start executes only an authentic, current release and scrubs its child environment', async (t) => {
  const fixture = makeBootstrapRuntimeFixture(t);
  const { renderBootstrap } = await import('../src/bootstrap.ts');
  const startScript = renderBootstrap(fixture.config);
  assert.ok(startScript.includes('ssh-keygen -Y verify'));
  assert.ok(startScript.includes('install.doctor.release'));
  assert.ok(startScript.includes('env -i'));
  assert.ok(startScript.includes('MAX_RELEASE_LIFETIME=604800'));
  assert.ok(startScript.includes('fetching verified release payloads in parallel'));
  assert.ok(startScript.includes('DOWNLOAD_PIDS+=("$!")'));
  assert.ok(startScript.includes("readonly APPROVED_PATH='/opt/homebrew/bin:/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'"));
  assert.ok(startScript.includes('PATH="$APPROVED_PATH"'));
  assert.ok(!startScript.includes('START_REF'));
  assert.doesNotThrow(() => execFileSync('bash', ['-n'], { input: startScript }));
  assert.throws(() => renderBootstrap({
    ...fixture.config,
    manifestUrl: `${fixture.config.manifestUrl}?mutable=1`,
  }));

  const childEnvironment = path.join(os.tmpdir(), `install-doctor-child-env-${crypto.randomUUID()}`);
  const curlLog = path.join(os.tmpdir(), `install-doctor-curl-log-${crypto.randomUUID()}`);
  t.after(() => { fs.rmSync(childEnvironment, { force: true }); });
  t.after(() => { fs.rmSync(curlLog, { force: true }); });
  const valid = fixture.createRelease({
    artifactBody: `#!/usr/bin/env bash
set -euo pipefail
env | sort > ${shellLiteral(childEnvironment)}
[ -f "$INSTALL_DOCTOR_CATALOG_PATH" ] && [ ! -L "$INSTALL_DOCTOR_CATALOG_PATH" ]
catalog_mode="$(stat -c '%a' "$INSTALL_DOCTOR_CATALOG_PATH" 2>/dev/null || stat -f '%Lp' "$INSTALL_DOCTOR_CATALOG_PATH")"
printf 'VERIFIED_CATALOG_MODE=%s\nVERIFIED_CATALOG_BODY=%s\n' "$catalog_mode" "$(cat "$INSTALL_DOCTOR_CATALOG_PATH")" >> ${shellLiteral(childEnvironment)}
`,
  });
  const success = fixture.run(startScript, valid, {
    AID_API_KEY: 'must-not-reach-the-provisioner',
    HTTPS_PROXY: 'http://must-not-reach-the-provisioner.invalid',
    NODE_OPTIONS: '--trace-warnings',
    DEBUG: 'install-doctor:*',
    INSTALL_DOCTOR_SELECTED_PACKAGES: 'docker-pushrm,sysz',
    INSTALL_DOCTOR_SELECTED_SUPPORTED_PATHS: 'developer',
    INSTALL_DOCTOR_LAZY_RESOLVER_REQUIREMENTS: 'chezmoi,installx',
    INSTALL_DOCTOR_USER: 'enrolled-user',
    SUDO_USER: 'must-not-reach-the-provisioner',
    MOCK_CURL_LOG: curlLog,
  });
  assert.equal(success.status, 0, success.stderr);
  assert.equal(success.signal, null);
  const childEnv = fs.readFileSync(childEnvironment, 'utf8');
  assert.match(childEnv, /^INSTALL_DOCTOR_RELEASE_ID=test$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_BOOTSTRAP_PLATFORM=(?:macos|linux)-(?:x64|arm64)$/m);
  assert.match(childEnv, new RegExp(`^INSTALL_DOCTOR_SOURCE_COMMIT=${'a'.repeat(40)}$`, 'm'));
  assert.match(childEnv, /^INSTALL_DOCTOR_ENGINE_PATH=.*install-doctor-engine\.mjs$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_ENGINE_SHA256=[a-f0-9]{64}$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_CATALOG_PATH=\/.*\/catalog\.json$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_CATALOG_SHA256=[a-f0-9]{64}$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_SELECTED_PACKAGES=docker-pushrm,sysz$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_SELECTED_SUPPORTED_PATHS=developer$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_LAZY_RESOLVER_REQUIREMENTS=chezmoi,installx$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_USER=enrolled-user$/m);
  assert.match(childEnv, /^VERIFIED_CATALOG_MODE=600$/m);
  assert.match(childEnv, /^VERIFIED_CATALOG_BODY=\[{"name":"fixture"}\]$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_SOURCE=(?:system|signed-archive)$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_NODE_VERSION=(?:22|24)\.[0-9]+\.[0-9]+$/m);
  assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_PLATFORM=(?:macos|linux)-(?:x64|arm64)$/m);
  const runtimeSource = childEnv.match(/^INSTALL_DOCTOR_RUNTIME_SOURCE=(.+)$/m)?.[1];
  const requestedUrls = fs.readFileSync(curlLog, 'utf8').trim().split('\n');
  if (runtimeSource === 'system') {
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_NODE=\/(?:opt|home|usr|bin)\//m);
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_SHA256=$/m);
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_SIZE=$/m);
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_ARCHIVE=$/m);
    assert.equal(requestedUrls.some(url => /\/node-(?:macos|linux)-/.test(url)), false, 'compatible system Node avoids the runtime download');
  } else {
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_NODE=$/m);
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_SHA256=[a-f0-9]{64}$/m);
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_SIZE=[1-9][0-9]*$/m);
    assert.match(childEnv, /^INSTALL_DOCTOR_RUNTIME_ARCHIVE=.*node-runtime\.tar\.gz$/m);
    assert.equal(requestedUrls.filter(url => /\/node-(?:macos|linux)-/.test(url)).length, 1, 'only the selected runtime is downloaded');
  }
  assert.doesNotMatch(childEnv, /^(AID_API_KEY|HTTPS_PROXY|NODE_OPTIONS|DEBUG|SUDO_USER)=/m);
  fixture.assertStageClean();

  const tamperedCatalog = fixture.createRelease();
  fs.appendFileSync(tamperedCatalog.catalog, 'tampered');
  const catalogFailure = fixture.run(startScript, tamperedCatalog);
  assert.notEqual(catalogFailure.status, 0);
  assert.match(catalogFailure.stderr, /(?:download exceeded its declared size limit|catalog (?:size|checksum) does not match the signed manifest)/);
  fixture.assertStageClean();

  const escapedCatalog = fixture.createRelease({
    catalogUrl: 'https://app.install.doctor/releases/test/../other/catalog.json',
  });
  const catalogUrlFailure = fixture.run(startScript, escapedCatalog);
  assert.notEqual(catalogUrlFailure.status, 0);
  assert.match(catalogUrlFailure.stderr, /release catalog URL does not match/);
  fixture.assertStageClean();

  const tamperedEngine = fixture.createRelease();
  const tamperedEngineBytes = fs.readFileSync(tamperedEngine.engine);
  tamperedEngineBytes[0] = (tamperedEngineBytes[0] ?? 0) ^ 1;
  fs.writeFileSync(tamperedEngine.engine, tamperedEngineBytes);
  const engineFailure = fixture.run(startScript, tamperedEngine);
  assert.notEqual(engineFailure.status, 0);
  assert.match(engineFailure.stderr, /engine checksum does not match the signed manifest/);
  fixture.assertStageClean();

  const tamperedRuntime = fixture.createRelease();
  const selectedRuntimePlatform = `${process.platform === 'darwin' ? 'macos' : 'linux'}-${process.arch}`;
  const runtimePath = tamperedRuntime.runtimes[selectedRuntimePlatform];
  assert.ok(runtimePath);
  fs.appendFileSync(runtimePath, 'tampered');
  const runtimeFailure = fixture.run(startScript, tamperedRuntime);
  if (runtimeSource === 'system') {
    assert.equal(runtimeFailure.status, 0, runtimeFailure.stderr);
  } else {
    assert.notEqual(runtimeFailure.status, 0);
    assert.match(runtimeFailure.stderr, /(?:download exceeded its declared size limit|runtime (?:size|checksum) does not match the signed manifest)/);
  }
  fixture.assertStageClean();

  const tamperedArtifact = fixture.createRelease();
  const tamperedBytes = fs.readFileSync(tamperedArtifact.artifact);
  tamperedBytes[0] = (tamperedBytes[0] ?? 0) ^ 1;
  fs.writeFileSync(tamperedArtifact.artifact, tamperedBytes);
  const artifactFailure = fixture.run(startScript, tamperedArtifact);
  assert.notEqual(artifactFailure.status, 0);
  assert.match(artifactFailure.stderr, /provisioner checksum does not match the signed manifest/);
  fixture.assertStageClean();

  const tamperedManifest = fixture.createRelease();
  fs.appendFileSync(tamperedManifest.manifest, 'release_id=attacker-release\n');
  const manifestFailure = fixture.run(startScript, tamperedManifest);
  assert.notEqual(manifestFailure.status, 0);
  assert.match(manifestFailure.stderr, /release manifest signature verification failed/);
  fixture.assertStageClean();

  const unknownSigner = fixture.createRelease({ keyId: 'untrusted-release-signer' });
  const signerFailure = fixture.run(startScript, unknownSigner);
  assert.notEqual(signerFailure.status, 0);
  assert.match(signerFailure.stderr, /release manifest uses an unknown signing identity/);
  fixture.assertStageClean();

  const mismatchedRelease = fixture.createRelease({ releaseId: 'other-release' });
  const releaseFailure = fixture.run(startScript, mismatchedRelease);
  assert.notEqual(releaseFailure.status, 0);
  assert.match(releaseFailure.stderr, /release manifest identity does not match/);
  fixture.assertStageClean();

  const escapedArtifact = fixture.createRelease({
    artifactUrl: 'https://app.install.doctor/releases/../api/v1/openapi.json',
  });
  const artifactUrlFailure = fixture.run(startScript, escapedArtifact);
  assert.notEqual(artifactUrlFailure.status, 0);
  assert.match(artifactUrlFailure.stderr, /release artifact URL does not match/);
  fixture.assertStageClean();

  const expired = fixture.createRelease({
    createdAt: Math.floor(Date.now() / 1000) - 120,
    expiresAt: Math.floor(Date.now() / 1000) - 60,
  });
  const expiryFailure = fixture.run(startScript, expired);
  assert.notEqual(expiryFailure.status, 0);
  assert.match(expiryFailure.stderr, /release manifest expired/);
  fixture.assertStageClean();

  const overlong = fixture.createRelease({
    createdAt: Math.floor(Date.now() / 1000) - 60,
    expiresAt: Math.floor(Date.now() / 1000) + 604800,
  });
  const overlongFailure = fixture.run(startScript, overlong);
  assert.notEqual(overlongFailure.status, 0);
  assert.match(overlongFailure.stderr, /lifetime exceeds the seven-day replay policy/);
  fixture.assertStageClean();

  const sshKeygenMock = path.join(fixture.mockBin, 'ssh-keygen');
  fs.writeFileSync(sshKeygenMock, '#!/bin/sh\nprintf "SSHSIG unavailable\\n" >&2\nexit 1\n', { mode: 0o700 });
  const verifierFailure = fixture.run(startScript, valid);
  assert.notEqual(verifierFailure.status, 0);
  assert.match(verifierFailure.stderr, /this ssh-keygen lacks SSHSIG support/);
  fixture.assertStageClean();
});

void test('Desktop Tools release policy is source-owned while legacy release verification remains available', async () => {
  const { renderBootstrap, parseBootstrapReleaseConfig } = await import('../src/bootstrap.ts');
  const { releaseObjectUrl, releasePolicy } = await import('../src/release-policy.ts');
  const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const desktopConfig = {
    product: 'desktop-tools',
    manifestUrl: 'https://desktop.tools/releases/release-1/manifest',
    signatureUrl: 'https://desktop.tools/releases/release-1/manifest.sig',
    signerIdentity: 'desktop-tools-production-1',
    signerPublicKey: key,
    profile: {
      id: 'profile-example', slug: 'example', revision: 'revision-7', digest: 'c'.repeat(64)
    }
  };
  const script = renderBootstrap(desktopConfig);
  assert.match(script, /readonly RELEASE_ORIGIN='https:\/\/desktop\.tools'/);
  assert.match(script, /readonly SIGNATURE_NAMESPACE='desktop\.tools\.release'/);
  assert.match(script, /readonly EXPECTED_MANIFEST_SCHEMA='10'/);
  assert.doesNotMatch(script, /download "\$debian_(?:inrelease|keyring|packages|tree)_url"/);
  assert.match(script, /readonly EXPECTED_PRODUCT_ID='desktop-tools'/);
  assert.match(script, /readonly DESKTOP_TOOLS_PROFILE_SLUG='example'/);
  assert.match(script, /DESKTOP_TOOLS_PROFILE_REVISION="\$DESKTOP_TOOLS_PROFILE_REVISION"/);
  assert.match(script, /true\|1\) provisioner_stdin=\/dev\/null/,
    'documented true and numeric 1 headless values must never reconnect provisioner stdin to the terminal');
  assert.match(script, /release manifest product does not match the bootstrap product/);
  assert.match(script, /desktop-tools\.engine|desktop-tools-engine\.mjs/);
  assert.match(script, /desktop-tools\.XXXXXXXX/);
  assert.doesNotThrow(() => execFileSync('bash', ['-n'], { input: script }));
  assert.equal(releaseObjectUrl('desktop-tools', 'release-1', 'desktop-tools-engine.mjs'),
    'https://desktop.tools/releases/release-1/desktop-tools-engine.mjs');
  assert.equal(releasePolicy('legacy-install-doctor').signatureNamespace, 'install.doctor.release');
  const legacyScript = renderBootstrap({
    manifestUrl: 'https://app.install.doctor/releases/legacy-1/manifest',
    signatureUrl: 'https://app.install.doctor/releases/legacy-1/manifest.sig',
    signerIdentity: 'legacy-production-1', signerPublicKey: key
  });
  assert.match(legacyScript, /readonly EXPECTED_MANIFEST_SCHEMA='5'/);
  assert.match(legacyScript, /readonly EXPECTED_PRODUCT_ID=''/);
  assert.match(legacyScript, /legacy release manifest must not claim a Desktop Tools product identity/);
  assert.throws(() => parseBootstrapReleaseConfig({
    ...desktopConfig,
    manifestUrl: 'https://app.install.doctor/releases/release-1/manifest'
  }));
  assert.throws(() => releaseObjectUrl('desktop-tools', 'release-1', 'install-doctor-engine.mjs'));
});

void test('Desktop Tools profile stage-zero executes a verified v10 runtime closure with evidence and broker delegation binding', async (t) => {
  const fixture = makeBootstrapRuntimeFixture(t, 'desktop-tools');
  const { renderBootstrap } = await import('../src/bootstrap.ts');
  const profile = {
    id: 'profile-example', slug: 'example', revision: 'revision-7', digest: 'c'.repeat(64)
  };
  const release = fixture.createRelease({
    artifactBody: '#!/usr/bin/env bash\nset -euo pipefail\nprintf "%s|%s|%s|%s\\n" "$DESKTOP_TOOLS_PROFILE_ID" "$DESKTOP_TOOLS_PROFILE_SLUG" "$DESKTOP_TOOLS_PROFILE_REVISION" "$DESKTOP_TOOLS_PROFILE_DIGEST"\nprintf "%s|%s|%s|%s|%s\\n" "$DESKTOP_TOOLS_OPENCODE_VERSION" "$DESKTOP_TOOLS_OPENCODE_SHA256" "$DESKTOP_TOOLS_SUPERVISOR_SHA256" "$DESKTOP_TOOLS_TOOLS_SHA256" "$DESKTOP_TOOLS_SBOM_PATH"\ndelegation_mode="$(stat -c "%a" "$DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_PATH" 2>/dev/null || stat -f "%Lp" "$DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_PATH")"\nprintf "%s|%s|%s|%s|%s\\n" "$DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_PATH" "$DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_SHA256" "$DESKTOP_TOOLS_BROKER_APPROVAL_MINIMUM_REVOCATION_EPOCH" "$delegation_mode" "${DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_URL:-absent}"\nprintf "%s|%s|%s|%s|%s\\n" "$INSTALL_DOCTOR_OFFLINE_BUNDLE_DIR" "$INSTALL_DOCTOR_OFFLINE_AUTHORITY_PATH" "$INSTALL_DOCTOR_OFFLINE_MODE" "$INSTALL_DOCTOR_OFFLINE_RUN_ID" "$INSTALL_DOCTOR_RENDERER"\n'
  });
  const result = fixture.run(renderBootstrap({ ...fixture.config, profile }), release, {
    HEADLESS_INSTALL: 'true',
    DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_PATH: '/tmp/caller-controlled.json',
    DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_SHA256: '0'.repeat(64),
    DESKTOP_TOOLS_BROKER_APPROVAL_MINIMUM_REVOCATION_EPOCH: '999999',
    DESKTOP_TOOLS_BROKER_APPROVAL_DELEGATION_URL: 'https://attacker.invalid/delegation.json',
    INSTALL_DOCTOR_OFFLINE_BUNDLE_DIR: '/media/desktop-tools/bundle',
    INSTALL_DOCTOR_OFFLINE_AUTHORITY_PATH: '/media/desktop-tools/authority.json',
    INSTALL_DOCTOR_OFFLINE_MODE: 'resume',
    INSTALL_DOCTOR_OFFLINE_RUN_ID: 'offline-run-7',
    INSTALL_DOCTOR_RENDERER: 'headless',
  });
  assert.equal(result.status, 0, result.stderr);
  const [profileBinding, runtimeBinding, delegationBinding, offlineBinding] = result.stdout.trim().split('\n');
  assert.equal(profileBinding, `profile-example|example|revision-7|${'c'.repeat(64)}`);
  assert.ok(runtimeBinding && delegationBinding);
  assert.match(runtimeBinding, /^2\.2\.5\|[a-f0-9]{64}\|[a-f0-9]{64}\|[a-f0-9]{64}\|\/.+\/release\.sbom\.json$/);
  assert.match(delegationBinding, /^\/.+\/broker-approval-signer-delegation\.json\|[a-f0-9]{64}\|7\|600\|absent$/);
  assert.equal(offlineBinding, '/media/desktop-tools/bundle|/media/desktop-tools/authority.json|resume|offline-run-7|headless');
  fixture.assertStageClean();
});

void test('Desktop Tools stage-zero rejects substituted, misplaced, and invalid broker approval delegation policy', async (t) => {
  const fixture = makeBootstrapRuntimeFixture(t, 'desktop-tools');
  const { renderBootstrap } = await import('../src/bootstrap.ts');
  const script = renderBootstrap(fixture.config);

  const substituted = fixture.createRelease();
  fs.appendFileSync(substituted.closure.brokerApprovalDelegation, 'substituted');
  const substitutedResult = fixture.run(script, substituted);
  assert.notEqual(substitutedResult.status, 0);
  assert.match(substitutedResult.stderr, /(?:download exceeded its declared size limit|broker approval delegation (?:size|checksum) does not match the signed manifest)/);
  fixture.assertStageClean();

  const misplaced = fixture.createRelease({
    brokerApprovalDelegationUrl: 'https://desktop.tools/releases/test/release.sbom.json',
  });
  const misplacedResult = fixture.run(script, misplaced);
  assert.notEqual(misplacedResult.status, 0);
  assert.match(misplacedResult.stderr, /broker approval delegation URL does not match the signed immutable release/);
  fixture.assertStageClean();

  const invalidEpoch = fixture.createRelease({ brokerApprovalMinimumRevocationEpoch: 'not-an-integer' });
  const invalidEpochResult = fixture.run(script, invalidEpoch);
  assert.notEqual(invalidEpochResult.status, 0);
  assert.match(invalidEpochResult.stderr, /broker approval delegation policy must contain integers/);
  fixture.assertStageClean();
});

void test('Desktop Tools stage-zero redirect, transfer ceiling, and truncation failures execute nothing', async (t) => {
  const fixture = makeBootstrapRuntimeFixture(t, 'desktop-tools');
  const { renderBootstrap } = await import('../src/bootstrap.ts');
  const marker = path.join(os.tmpdir(), `desktop-tools-executed-${crypto.randomUUID()}`);
  t.after(() => { fs.rmSync(marker, { force: true }); });
  const artifactBody = `#!/usr/bin/env bash\n: > ${JSON.stringify(marker)}\n`;
  const script = renderBootstrap({
    ...fixture.config,
    profile: { id: 'profile-example', slug: 'example', revision: 'revision-7', digest: 'c'.repeat(64) }
  });

  const redirect = fixture.createRelease({ artifactBody });
  const redirectResult = fixture.run(script, redirect, {
    MOCK_REDIRECT_URL: 'https://desktop.tools/releases/test/provision.sh'
  });
  assert.notEqual(redirectResult.status, 0);
  assert.equal(fs.existsSync(marker), false, 'redirect failure must not execute the provisioner');
  fixture.assertStageClean();

  const truncated = fixture.createRelease({ artifactBody });
  const truncatedResult = fixture.run(script, truncated, {
    MOCK_TRUNCATE_URL: 'https://desktop.tools/releases/test/provision.sh'
  });
  assert.notEqual(truncatedResult.status, 0);
  assert.match(truncatedResult.stderr, /provisioner size does not match/);
  assert.equal(fs.existsSync(marker), false, 'truncated download must not execute the provisioner');
  fixture.assertStageClean();

  const oversized = fixture.createRelease({ artifactBody });
  fs.appendFileSync(oversized.manifest, `#${'x'.repeat(16_384)}\n`);
  const oversizedResult = fixture.run(script, oversized, {
    MOCK_OVERSIZE_URL: 'https://desktop.tools/releases/test/manifest'
  });
  assert.notEqual(oversizedResult.status, 0);
  assert.equal(fs.existsSync(marker), false, 'oversized transfer must not execute the provisioner');
  fixture.assertStageClean();
});

void test('Rendered /start gates the kernel and architecture before any release download', async (t) => {
  const fixture = makeBootstrapRuntimeFixture(t);
  const { renderBootstrap } = await import('../src/bootstrap.ts');
  const startScript = renderBootstrap(fixture.config);
  const release = fixture.createRelease({
    artifactBody: '#!/usr/bin/env bash\nset -euo pipefail\nprintf "%s\\n" "$INSTALL_DOCTOR_BOOTSTRAP_PLATFORM"\n',
  });

  for (const [kernel, machine, expected] of [
    ['Darwin', 'x86_64', 'macos-x64'],
    ['Darwin', 'arm64', 'macos-arm64'],
    ['Linux', 'x86_64', 'linux-x64'],
    ['Linux', 'aarch64', 'linux-arm64'],
    ['Linux', 'arm64', 'linux-arm64'],
  ]) {
    const result = fixture.run(startScript, release, { MOCK_UNAME_S: kernel, MOCK_UNAME_M: machine });
    assert.equal(result.status, 0, `${String(kernel)}/${String(machine)}: ${result.stderr}`);
    assert.equal(result.stdout.trim(), expected);
    fixture.assertStageClean();
  }

  for (const [kernel, machine] of [
    ['FreeBSD', 'amd64'],
    ['MINGW64_NT-10.0', 'x86_64'],
    ['Linux', 'riscv64'],
    ['Darwin', 'powerpc'],
  ]) {
    const marker = path.join(os.tmpdir(), `install-doctor-curl-marker-${crypto.randomUUID()}`);
    t.after(() => { fs.rmSync(marker, { force: true }); });
    const result = fixture.run(startScript, release, {
      MOCK_UNAME_S: kernel,
      MOCK_UNAME_M: machine,
      MOCK_CURL_MARKER: marker,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`unsupported bootstrap platform: ${String(kernel)}/${String(machine)}`));
    assert.equal(fs.existsSync(marker), false, 'unsupported platforms must fail before curl runs');
    fixture.assertStageClean();
  }
});

void test('Control Plane Phase 1: Better Auth D1 drift inspection and session handling under cloudflare:workers mock', async () => {
  const app = await loadWorkerApp();

  // 1. Unauthenticated POST /api/auth-migrate must fail closed (401)
  const unauthMig = await app.fetch(
    new Request('https://app.install.doctor/api/auth-migrate', { method: 'POST' }),
    TEST_ENV
  );
  assert.equal(unauthMig.status, 401);

  // 2. Admin-authenticated POST /api/auth-migrate inspects the reviewed schema without mutating it.
  const authMig = await app.fetch(
    new Request('https://app.install.doctor/api/auth-migrate', {
      method: 'POST',
      headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}` },
    }),
    TEST_ENV
  );
  assert.equal(authMig.status, 200);
  const migBody = z.looseObject({ message: z.string(), created: z.array(z.unknown()), added: z.array(z.unknown()), indexes: z.array(z.unknown()) }).parse(await authMig.json());
  assert.equal(migBody.message, 'no migrations needed');
  assert.deepEqual(migBody.created, []);
  assert.deepEqual(migBody.added, []);
  assert.deepEqual(migBody.indexes, []);

  // 3. GET /api/auth/get-session returns clean null session when unauthenticated (with Cache-Control: no-store)
  const sessRes = await app.fetch(
    new Request('https://app.install.doctor/api/auth/get-session', {
      headers: { accept: 'application/json', 'cf-connecting-ip': '203.0.113.42' },
    }),
    TEST_ENV
  );
  assert.equal(sessRes.status, 200);
  assert.ok(sessRes.headers.get('cache-control')?.includes('no-store'));
  /** @type {unknown} */
  const sessBody = await sessRes.json();
  assert.equal(sessBody, null);
});

void test('Catalog detail exposes the validated lazy-load decision', async () => {
  const app = await loadWorkerApp();
  const response = await app.fetch(new Request('https://app.install.doctor/api/catalog/xz'), TEST_ENV);
  assert.equal(response.status, 200);
  const body = z.looseObject({
    deliveryMode: z.string(), loadPolicy: z.string(), loadRationale: z.string(),
  }).parse(await response.json());
  assert.equal(body.deliveryMode, 'lazy');
  assert.equal(body.loadPolicy, 'lazy');
  assert.equal(body.loadRationale, 'default-lazy');
});

void test('Control Plane Phase 2: Fleet Drift Radar, Cryptographic Execution Receipts & Semantic Catalog Search', async () => {
  const app = await loadWorkerApp();

  // 1. POST /api/v1/fleet/drift
  const driftRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/fleet/drift', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        desired: {
          machineId: 'ubuntu-megabyte-space',
          packages: ['git', 'ripgrep', 'tmux'],
          services: ['alloy'],
        },
        observed: {
          installedPackages: ['git', 'ripgrep'],
          runningServices: [],
          sshPort: 22,
          cloudflareOnlyIngress: false,
          autologinConfigured: true,
        },
      }),
    }),
    TEST_ENV
  );
  assert.equal(driftRes.status, 200);
  const driftJson = z.looseObject({ converged: z.boolean(), missingPackages: z.array(z.string()), stoppedServices: z.array(z.string()), healingPlan: z.array(z.string()) }).parse(await driftRes.json());
  assert.equal(driftJson.converged, false);
  assert.deepEqual(driftJson.missingPackages, ['tmux']);
  assert.deepEqual(driftJson.stoppedServices, ['alloy']);
  assert.ok(driftJson.healingPlan.includes('cloudflare-firewall'));

  // 2. POST /api/v1/receipts/mint & /api/v1/receipts/verify are authenticated.
  const unauthenticatedReceipt = await app.fetch(
    new Request('https://app.install.doctor/api/v1/receipts/mint', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
    TEST_ENV
  );
  assert.equal(unauthenticatedReceipt.status, 401);

  const mintRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/receipts/mint', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        receiptId: 'rcpt-edge-01',
        tenantId: 'tenant-alpha',
        machineId: 'ubuntu-megabyte-space',
        runId: 'run-edge-01',
        blueprintDigest: 'b'.repeat(64),
        action: 'cloudflare-firewall',
        exitCode: 0,
      }),
    }),
    TEST_ENV
  );
  assert.equal(mintRes.status, 201);
  const receipt = z.looseObject({ receiptHash: z.string() }).parse(await mintRes.json());
  assert.equal(receipt.receiptHash.length, 64);

  const verRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/receipts/verify', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(receipt),
    }),
    TEST_ENV
  );
  assert.equal(verRes.status, 200);
  const verJson = z.looseObject({ valid: z.boolean() }).parse(await verRes.json());
  assert.equal(verJson.valid, true);

  const tamperedRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/receipts/verify', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ ...receipt, machineId: 'other-machine' }),
    }),
    TEST_ENV
  );
  assert.equal(tamperedRes.status, 200);
  assert.equal(z.looseObject({ valid: z.boolean() }).parse(await tamperedRes.json()).valid, false);

  const staleRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/receipts/mint', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        receiptId: 'rcpt-stale-01',
        tenantId: 'tenant-alpha',
        machineId: 'ubuntu-megabyte-space',
        runId: 'run-stale-01',
        blueprintDigest: 'b'.repeat(64),
        action: 'cloudflare-firewall',
        exitCode: 0,
        timestamp: '2020-01-01T00:00:00.000Z',
      }),
    }),
    TEST_ENV
  );
  assert.equal(staleRes.status, 409);
  assert.equal(errorResponse.parse(await staleRes.json()).error, 'receipt_outside_replay_window');

  // 3. GET /api/v1/catalog/semantic
  const semRes = await app.fetch(
    new Request('https://app.install.doctor/api/v1/catalog/semantic?q=ripgrep+search&os=macos&limit=5'),
    TEST_ENV
  );
  assert.equal(semRes.status, 200);
  const semJson = z.looseObject({ count: z.number(), matches: z.array(z.looseObject({ name: z.string() })) }).parse(await semRes.json());
  assert.ok(semJson.count >= 1);
  assert.equal(semJson.matches[0]?.name, 'ripgrep');
});

void test('Stateless blueprint HTTP routes round-trip the canonical Markdown and digest', async () => {
  const app = await loadWorkerApp();
  /** @type {unknown} */
  const blueprint = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../aid-core/test/fixtures/environment-v1.json'), 'utf8'));
  const json = JSON.stringify(blueprint);
  /** @param {string} action @param {string} body @param {string} [contentType] */
  function request(action, body, contentType = 'application/json') {
    return app.fetch(new Request(`https://app.install.doctor/api/environment/${action}`, {
      method: 'POST', headers: { 'content-type': contentType }, body,
    }), TEST_ENV);
  }

  const valid = await request('validate', json);
  assert.equal(valid.status, 200);
  const digest = await blueprintDigest(blueprint);
  assert.deepEqual(await valid.json(), { valid: true, revision: 'migration-source', digest });

  const exported = await request('export', json);
  assert.equal(exported.status, 200);
  assert.equal(exported.headers.get('content-type'), 'text/markdown; charset=utf-8');
  const imported = await request('import', await exported.text(), 'text/markdown');
  assert.equal(imported.status, 200);
  assert.deepEqual(await imported.json(), { blueprint, digest });

  const diff = await request('diff', JSON.stringify({ from: blueprint, to: blueprint }));
  assert.equal(diff.status, 200);
  assert.deepEqual(await diff.json(), { changed: false, fromDigest: digest, toDigest: digest, changes: [] });

  const malformed = await request('diff', 'null');
  assert.equal(malformed.status, 400);
  assert.equal(typeof errorResponse.parse(await malformed.json()).error, 'string');
});

void test('Persisted blueprint preview detects stale revisions without changing desired state', async () => {
  const app = await loadWorkerApp();
  const env = { ...TEST_ENV, DB: testDatabase() };
  const base = 'https://app.install.doctor/api/environment';
  /** @type {unknown} */
  const blueprint = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../aid-core/test/fixtures/environment-v1.json'), 'utf8'));
  const tenant = 'tenant-blueprint-preview';
  const headers = { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}`, 'content-type': 'application/json' };
  const currentUrl = `${base}/current?tenant=${tenant}`;
  const saved = await app.fetch(new Request(currentUrl, {
    method: 'PUT', headers, body: JSON.stringify({ tenant, blueprint }),
  }), env);
  assert.equal(saved.status, 200);

  const read = await app.fetch(new Request(currentUrl, { headers }), env);
  assert.equal(read.status, 200);
  const persisted = z.looseObject({ revision: z.string(), digest: z.string() });
  const before = persisted.parse(await read.json());
  assert.equal(before.revision, 'migration-source');

  /** @param {string} expectedRevision */
  function preview(expectedRevision) {
    return app.fetch(new Request(`${base}/apply`, {
      method: 'POST', headers, body: JSON.stringify({ tenant, observed: blueprint, dryRun: true, expectedRevision }),
    }), env);
  }
  const stale = await preview('stale-revision');
  assert.equal(stale.status, 409);
  assert.equal(errorResponse.parse(await stale.json()).error, 'revision_mismatch');
  const expected = await preview(before.revision);
  assert.equal(expected.status, 200);
  const proposal = z.looseObject({ applied: z.literal(false), desiredDigest: z.string(), changes: z.array(z.unknown()) });
  assert.deepEqual(proposal.parse(await expected.json()).changes, []);
  assert.deepEqual(persisted.parse(await (await app.fetch(new Request(currentUrl, { headers }), env)).json()), before);
});

void test('desired-state summary includes effective role and machine packages', async () => {
  const app = await loadWorkerApp();
  const fixture = path.resolve(__dirname, '../../aid-core/test/fixtures/environment-v2.json');
  const blueprint = validateEnvironment(JSON.parse(fs.readFileSync(fixture, 'utf8')));
  assert.equal(blueprint.schemaVersion, 2);
  assert.ok(blueprint.roles[0]);
  assert.ok(blueprint.machines[0]);
  blueprint.defaults.packages.push('test-removed-package');
  blueprint.roles[0].packages.push('test-role-package');
  blueprint.machines[0].packageOverrides.add.push('test-machine-package');
  for (const machine of blueprint.machines) {
    machine.packageOverrides.remove.push('test-removed-package');
  }
  const row = { markdown: exportMarkdown(blueprint), updated_at: '2026-11-26T00:00:00Z' };
  const db = {
    prepare() {
      return {
        /** @param {string} tenant */
        bind(tenant) {
          assert.equal(tenant, 'tenant-overlay');
          return { first: () => Promise.resolve(row) };
        },
      };
    },
  };
  const response = await app.fetch(new Request(
    'https://app.install.doctor/api/environment/current?tenant=tenant-overlay',
    { headers: { authorization: `Bearer ${TEST_ENV.AID_ADMIN_TOKEN}` } }
  ), { ...TEST_ENV, DB: db });
  assert.equal(response.status, 200);
  const { summary } = z.looseObject({
    summary: z.looseObject({ unknownPackages: z.array(z.string()) }),
  }).parse(await response.json());
  assert.deepEqual(summary.unknownPackages.filter(name => name.startsWith('test-')), [
    'test-machine-package',
    'test-role-package',
  ]);
});

void test('Control Plane security: desired-state metadata is authenticated and requests are bounded/correlated', async () => {
  const app = await loadWorkerApp();

  const desiredRead = await app.fetch(
    new Request('https://app.install.doctor/api/environment/current?tenant=tenant-alpha'),
    TEST_ENV
  );
  assert.equal(desiredRead.status, 401);
  assert.ok(desiredRead.headers.get('x-request-id'));
  assert.equal(errorResponse.parse(await desiredRead.json()).error, 'unauthorized');

  const preview = await app.fetch(
    new Request('https://app.install.doctor/api/environment/apply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tenant: 'tenant-alpha', observed: {}, dryRun: true }),
    }),
    TEST_ENV
  );
  assert.equal(preview.status, 401);

  const oversized = await app.fetch(
    new Request('https://app.install.doctor/api/v1/github/repos/scan', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '1048577' },
      body: '{}',
    }),
    TEST_ENV
  );
  assert.equal(oversized.status, 413);
  const oversizedBody = errorResponse.extend({ requestId: z.string() }).parse(await oversized.json());
  assert.equal(oversizedBody.error, 'request_too_large');
  assert.equal(typeof oversizedBody.requestId, 'string');
  assert.equal('detail' in oversizedBody, false);
});

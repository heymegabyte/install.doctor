import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  INSTALL_COMMAND,
  INSTALLER_PREFERENCE,
  SOFTWARE_PACKAGE_COUNT,
  POST_INSTALL_SCRIPTS,
} from '../src/mcp-worker.ts';

void test('the Worker reports the checked-in provisioning catalog, hook inventory and launcher', () => {
  const repo = new URL('../../../../../', import.meta.url);
  const catalog = JSON.parse(
    execFileSync(
      'yq',
      [
        '-oj',
        '{ "order": .installerPreference, "count": (.softwarePackages | length) }',
        fileURLToPath(new URL('software.yml', repo)),
      ],
      { encoding: 'utf8' },
    ),
  );
  assert.deepEqual(INSTALLER_PREFERENCE, catalog.order);
  assert.equal(SOFTWARE_PACKAGE_COUNT, catalog.count);
  const hooks = readdirSync(new URL('home/dot_local/bin/post-installx/', repo))
    .map((n) => n.match(/^executable_post-(.+)\.sh$/)?.[1])
    .filter(Boolean)
    .sort();
  assert.deepEqual(POST_INSTALL_SCRIPTS, hooks);
  assert(
    readFileSync(
      new URL('docs/getting-started/faqs.md', repo),
      'utf8',
    ).includes(INSTALL_COMMAND),
  );
});

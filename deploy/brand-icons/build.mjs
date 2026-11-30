import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const config = JSON.parse(readFileSync(new URL('./wrangler.json', import.meta.url), 'utf8'));
const source = new URL('../../site/src/', import.meta.url);
const output = new URL('./dist/', import.meta.url);

for (const { pattern } of config.routes) {
  const relativePath = pattern.slice('install.doctor/'.length, -1);
  const target = new URL(relativePath, output);
  mkdirSync(dirname(fileURLToPath(target)), { recursive: true });
  copyFileSync(new URL(relativePath, source), target);
}

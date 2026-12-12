import { fileURLToPath } from 'node:url';
import { createThemeToolsTypedLintConfig } from '../aid-core/vendor/theme-tools/typed-eslint-config.js';

const tsconfigRootDir = fileURLToPath(new URL('../../', import.meta.url));

// Each path has existing strict source diagnostics. Remove it once the module passes.
const pendingSourceFiles = [
  'src/better-auth-options.ts',
  'src/index.ts',
].map(file => `packages/control-plane/${file}`);

export default [
  { ignores: pendingSourceFiles },
  ...createThemeToolsTypedLintConfig({
    tsconfigRootDir,
    profile: 'strict',
    project: 'packages/control-plane/tsconfig.json',
    files: ['packages/control-plane/src/**/*.ts'],
  }),
  ...createThemeToolsTypedLintConfig({
    tsconfigRootDir,
    profile: 'strict',
    project: 'packages/control-plane/tsconfig.tooling.json',
    files: ['packages/control-plane/scripts/**/*.mjs', 'scripts/build-desktop-tools-release.mjs', 'scripts/verify-desktop-tools-release.mjs'],
  }),
  ...createThemeToolsTypedLintConfig({
    tsconfigRootDir,
    profile: 'strict',
    project: 'packages/control-plane/tsconfig.test.json',
    files: ['packages/control-plane/test/**/*.mjs'],
  }),
];

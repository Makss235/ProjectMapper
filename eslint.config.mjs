// ESLint flat config. ARCH-01: layer import rules are enforced with `no-restricted-imports`
// (the base rule also catches `import type`, so core cannot even reference `vscode` types).
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const NODE_BUILTINS = [
  'assert', 'buffer', 'child_process', 'crypto', 'events', 'fs', 'fs/promises', 'http', 'https', 'module',
  'net', 'os', 'path', 'process', 'stream', 'url', 'util', 'worker_threads', 'zlib',
];
const nodeBuiltins = [...NODE_BUILTINS, ...NODE_BUILTINS.map((n) => `node:${n}`)];
const WEBVIEW_PACKAGES = ['react', 'react-dom', 'react-dom/*', '@xyflow/*', 'elkjs', 'elkjs/*', 'dompurify', 'markdown-it'];

const layer = (message) => ({ message: `ARCH-01: ${message}` });

export default defineConfig(
  {
    ignores: [
      'dist/**', 'out/**', 'node_modules/**', '.vscode-test/**', 'coverage/**', 'ts/**', '.cache/**',
      'test/fixtures/**', 'src/extension/git/git.d.ts', '**/*.vsix',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      'eqeqeq': ['error', 'always', { null: 'ignore' }],
      'no-console': 'off',
    },
  },
  {
    // React props are declared with method syntax (`onClick(): void`) and passed around as values.
    files: ['src/webview/**/*.tsx'],
    rules: { '@typescript-eslint/unbound-method': 'off' },
  },
  {
    files: ['**/*.mjs', '**/*.js', '**/*.cjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  // ── ARCH-01: layer boundaries ──────────────────────────────────────────────
  {
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: '^(?!\\./)', ...layer('src/shared may only import other files of src/shared (types and constants only).') }],
      }],
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{ name: 'vscode', ...layer('src/core must not import vscode.') }],
        patterns: [
          { group: nodeBuiltins, ...layer('src/core must not use Node built-ins (files, crypto, processes are passed in through interfaces).') },
          { group: ['**/extension', '**/extension/**', '**/webview', '**/webview/**'], ...layer('src/core may import only src/shared and src/core.') },
          { group: WEBVIEW_PACKAGES, ...layer('UI packages belong to src/webview.') },
        ],
      }],
    },
  },
  {
    files: ['src/webview/**/*.ts', 'src/webview/**/*.tsx'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: [{ name: 'vscode', ...layer('src/webview runs in the browser and talks to the extension only via postMessage.') }],
        patterns: [
          { group: nodeBuiltins, ...layer('src/webview runs in the browser: no Node built-ins.') },
          { group: ['**/core', '**/core/**', '**/extension', '**/extension/**'], ...layer('src/webview may import only src/shared and src/webview.') },
          { group: ['web-tree-sitter', 'minisearch', 'ajv'], ...layer('extension-host packages are not allowed in src/webview.') },
        ],
      }],
    },
  },
  {
    files: ['src/extension/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['**/webview', '**/webview/**'], ...layer('src/extension must not import src/webview (use the postMessage protocol).') },
          { group: WEBVIEW_PACKAGES, ...layer('UI packages belong to src/webview.') },
        ],
      }],
    },
  },
);

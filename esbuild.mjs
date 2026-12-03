// Build script: two bundles (extension: node/cjs, webview: browser/esm) + ELK layout worker,
// copies tree-sitter wasm files into dist/wasm, optionally bundles integration tests.
//
//   node esbuild.mjs               dev build (sourcemaps)
//   node esbuild.mjs --production  minified build without sourcemaps
//   node esbuild.mjs --watch       incremental rebuild of extension + webview
//   node esbuild.mjs --tests       dev build + integration tests into out/test/integration*
import * as esbuild from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const production = args.has('--production');
const watch = args.has('--watch');
const tests = args.has('--tests');

/** @type {import('esbuild').Plugin} */
const logPlugin = {
  name: 'log',
  setup(build) {
    build.onEnd((result) => {
      for (const e of result.errors) {
        console.error(`✘ [ERROR] ${e.text}${e.location ? ` (${e.location.file}:${e.location.line}:${e.location.column})` : ''}`);
      }
      if (watch) console.log(`[watch] build finished (${result.errors.length} errors)`);
    });
  },
};

/** Copies the runtime and language grammars into dist/wasm for the extension and VSIX. */
function copyWasm() {
  const out = join(root, 'dist', 'wasm');
  mkdirSync(out, { recursive: true });
  const pairs = [
    ['node_modules/web-tree-sitter/web-tree-sitter.wasm', 'tree-sitter.wasm'],
    ['node_modules/tree-sitter-python/tree-sitter-python.wasm', 'tree-sitter-python.wasm'],
    ['node_modules/tree-sitter-c/tree-sitter-c.wasm', 'tree-sitter-c.wasm'],
    ['node_modules/tree-sitter-cpp/tree-sitter-cpp.wasm', 'tree-sitter-cpp.wasm'],
    ['node_modules/tree-sitter-c/LICENSE', 'tree-sitter-c.LICENSE'],
    ['node_modules/tree-sitter-cpp/LICENSE', 'tree-sitter-cpp.LICENSE'],
  ];
  for (const [from, to] of pairs) {
    const src = join(root, from);
    if (!existsSync(src)) throw new Error(`wasm not found: ${from}`);
    copyFileSync(src, join(out, to));
  }
}

/** @type {import('esbuild').BuildOptions} */
const extensionOptions = {
  entryPoints: [join(root, 'src/extension/extension.ts')],
  outfile: join(root, 'dist/extension.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['vscode'],
  // The ESM build of web-tree-sitter relies on `import.meta.url`, which is empty in a CJS bundle:
  // use its CommonJS build (T-1.1, checked by the integration tests on the built bundle).
  alias: { 'web-tree-sitter': join(root, 'node_modules/web-tree-sitter/web-tree-sitter.cjs') },
  sourcemap: !production,
  minify: production,
  logLevel: 'warning',
  plugins: [logPlugin],
};

/** @type {import('esbuild').BuildOptions} */
const webviewOptions = {
  entryPoints: [join(root, 'src/webview/main.tsx')],
  outfile: join(root, 'dist/webview/webview.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: ['chrome120'],
  jsx: 'automatic',
  sourcemap: production ? false : 'inline',
  minify: production,
  define: { 'process.env.NODE_ENV': production ? '"production"' : '"development"' },
  loader: { '.svg': 'dataurl' },
  logLevel: 'warning',
  plugins: [logPlugin],
};

const workerEntry = join(root, 'src/webview/canvas/layout.worker.ts');
/** @type {import('esbuild').BuildOptions | undefined} */
const workerOptions = existsSync(workerEntry)
  ? {
      entryPoints: [workerEntry],
      outfile: join(root, 'dist/webview/layout.worker.js'),
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: ['chrome120'],
      sourcemap: production ? false : 'inline',
      minify: production,
      logLevel: 'warning',
      plugins: [logPlugin],
    }
  : undefined;

function findTests(dir) {
  const result = [];
  if (!existsSync(dir)) return result;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) result.push(...findTests(full));
    else if (name.endsWith('.test.ts')) result.push(full);
  }
  return result;
}

/** @returns {import('esbuild').BuildOptions | undefined} */
function testOptions() {
  const entries = ['integration', 'integration-requests', 'integration-native'].flatMap((dir) => findTests(join(root, 'test', dir)));
  if (entries.length === 0) return undefined;
  return {
    entryPoints: entries,
    outdir: join(root, 'out/test'),
    outbase: join(root, 'test'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['vscode', 'mocha'],
    sourcemap: true,
    logLevel: 'warning',
    plugins: [logPlugin],
  };
}

async function main() {
  copyWasm();
  const configs = [extensionOptions, webviewOptions, workerOptions].filter(Boolean);
  if (tests) {
    const t = testOptions();
    if (t) configs.push(t);
  }
  if (watch) {
    const contexts = await Promise.all(configs.map((c) => esbuild.context(c)));
    await Promise.all(contexts.map((c) => c.watch()));
    console.log('[watch] watching for changes…');
    return;
  }
  const started = Date.now();
  await Promise.all(configs.map((c) => esbuild.build(c)));
  const outs = configs.map((c) => relative(root, c.outfile ?? c.outdir ?? '')).join(', ');
  console.log(`built ${outs} in ${Date.now() - started} ms${production ? ' (production)' : ''}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

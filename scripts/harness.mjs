// Builds the webview harness into out/harness: dist/webview + a fake extension running the core
// over the IR of a project folder.   node scripts/harness.mjs [projectDir]   (after npm run build)
import * as esbuild from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const project = process.argv[2] ?? join(root, 'test/fixtures/sample-project');
const out = join(root, 'out/harness');
mkdirSync(out, { recursive: true });

await esbuild.build({ entryPoints: [join(root, 'test/harness/make-ir.ts')], bundle: true, platform: 'node', format: 'cjs', outfile: join(out, 'make-ir.cjs'), logLevel: 'warning', alias: { 'web-tree-sitter': join(root, 'node_modules/web-tree-sitter/web-tree-sitter.cjs') } });
const ir = execFileSync(process.execPath, [join(out, 'make-ir.cjs'), project, join(root, 'dist/wasm')], { maxBuffer: 256 * 1024 * 1024 }).toString();
writeFileSync(join(out, 'ir.js'), `window.PM_IR = ${ir};\n`);
const ru = readFileSync(join(root, 'l10n/bundle.l10n.ru.json'), 'utf8');
writeFileSync(join(out, 'ru.js'), `if (location.search.includes('lang=ru')) { window.PM_STRINGS = ${ru}; window.PM_LOCALE = 'ru'; }\n`);
await esbuild.build({ entryPoints: [join(root, 'test/harness/fake-extension.ts')], bundle: true, platform: 'browser', format: 'iife', outfile: join(out, 'fake-extension.js'), logLevel: 'warning' });
for (const f of ['webview.js', 'webview.css', 'layout.worker.js']) copyFileSync(join(root, 'dist/webview', f), join(out, f));
const theme = readFileSync(join(root, 'test/harness/theme-dark.css'), 'utf8');
writeFileSync(join(out, 'index.html'), `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>${theme}</style><link rel="stylesheet" href="webview.css"></head>
<body data-panel="main" data-worker-uri="layout.worker.js"><div id="root"></div>
<script src="ir.js"></script><script src="ru.js"></script><script src="fake-extension.js"></script><script type="module" src="webview.js"></script></body></html>`);
console.log(`harness: ${out}/index.html`);

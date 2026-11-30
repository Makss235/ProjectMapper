// T-5.6: every Mermaid file produced by the unit tests (test/fixtures/mermaid/*.mmd and
// .cache/mermaid/*.mmd) must render with mermaid-cli. Used in CI after the unit tests.
//   node scripts/check-mermaid.mjs   (needs network for `npx @mermaid-js/mermaid-cli`)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MMDC = '@mermaid-js/mermaid-cli@12.2.0';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['test/fixtures/mermaid', '.cache/mermaid']
  .map((d) => join(root, d))
  .filter((d) => existsSync(d))
  .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.mmd')).map((f) => join(d, f)));
if (files.length === 0) {
  console.error('✘ no .mmd files found (run the unit tests first)');
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), 'pm-mmdc-'));
const puppeteer = join(tmp, 'puppeteer.json');
const config = { args: ['--no-sandbox'] };
if (process.env.PUPPETEER_EXECUTABLE_PATH) config.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
writeFileSync(puppeteer, JSON.stringify(config));
let failed = 0;
for (const f of files) {
  try {
    execFileSync('npx', ['-y', MMDC, '-p', puppeteer, '-i', f, '-o', join(tmp, 'out.svg'), '-q'], { stdio: 'pipe', shell: process.platform === 'win32' });
    console.log(`✔ ${f.slice(root.length + 1)}`);
  } catch (err) {
    failed++;
    console.error(`✘ ${f.slice(root.length + 1)}\n${err.stderr?.toString() ?? err}`);
  }
}
rmSync(tmp, { recursive: true, force: true });
process.exit(failed > 0 ? 1 : 0);

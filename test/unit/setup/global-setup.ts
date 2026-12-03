// Vitest global setup: puts the tree-sitter wasm files into `.cache/wasm` with the same names as in
// `dist/wasm` (see esbuild.mjs), so unit tests load the grammar exactly like the extension does.
// It also clones psf/requests (pinned tag) into `.cache/requests` for the acceptance test; when the
// clone fails (offline) that test is skipped. Set PM_NO_REQUESTS=1 to skip the clone.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const WASM_DIR = join(__dirname, '../../../.cache/wasm');
export const REQUESTS_DIR = join(__dirname, '../../../.cache/requests');
const REQUESTS_TAG = 'v2.32.3';

function cloneRequests(): void {
  if (process.env.PM_NO_REQUESTS || existsSync(join(REQUESTS_DIR, 'src/requests/sessions.py'))) return;
  rmSync(REQUESTS_DIR, { recursive: true, force: true });
  try {
    execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', REQUESTS_TAG, 'https://github.com/psf/requests.git', REQUESTS_DIR], { stdio: 'ignore', timeout: 60000 });
  } catch {
    rmSync(REQUESTS_DIR, { recursive: true, force: true });
    console.warn('global-setup: cannot clone psf/requests, the acceptance test is skipped');
  }
}

export default function setup(): void {
  const root = join(__dirname, '../../..');
  mkdirSync(WASM_DIR, { recursive: true });
  const pairs: Array<[string, string]> = [
    ['node_modules/web-tree-sitter/web-tree-sitter.wasm', 'tree-sitter.wasm'],
    ['node_modules/tree-sitter-python/tree-sitter-python.wasm', 'tree-sitter-python.wasm'],
    ['node_modules/tree-sitter-c/tree-sitter-c.wasm', 'tree-sitter-c.wasm'],
    ['node_modules/tree-sitter-cpp/tree-sitter-cpp.wasm', 'tree-sitter-cpp.wasm'],
  ];
  for (const [from, to] of pairs) {
    const src = join(root, from);
    if (!existsSync(src)) throw new Error(`wasm not found: ${from} (run npm ci)`);
    copyFileSync(src, join(WASM_DIR, to));
  }
  cloneRequests();
}

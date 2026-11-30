// Merges l10n/pending/*.json (translations added by parallel work) into l10n/bundle.l10n.ru.json,
// writes the bundle with sorted keys and removes the merged pending files.
// A key with two different translations is reported and its pending file is kept.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundlePath = join(root, 'l10n/bundle.l10n.ru.json');
const pendingDir = join(root, 'l10n/pending');
const bundle = JSON.parse(readFileSync(bundlePath, 'utf8'));
let conflicts = 0;
let merged = 0;

if (existsSync(pendingDir)) {
  for (const name of readdirSync(pendingDir).filter((n) => n.endsWith('.json')).sort()) {
    const file = join(pendingDir, name);
    const entries = JSON.parse(readFileSync(file, 'utf8'));
    let fileConflicts = 0;
    for (const [k, v] of Object.entries(entries)) {
      if (k in bundle && bundle[k] !== v) {
        console.error(`conflict in ${name}: ${JSON.stringify(k)}: ${JSON.stringify(bundle[k])} vs ${JSON.stringify(v)}`);
        fileConflicts++;
        continue;
      }
      bundle[k] = v;
      merged++;
    }
    conflicts += fileConflicts;
    if (fileConflicts === 0) rmSync(file);
  }
  if (readdirSync(pendingDir).length === 0) rmSync(pendingDir, { recursive: true });
}

const sorted = Object.fromEntries(Object.entries(bundle).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
writeFileSync(bundlePath, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
console.log(`l10n merge: ${merged} entries merged, ${conflicts} conflicts, ${Object.keys(sorted).length} keys total`);
process.exit(conflicts > 0 ? 1 : 0);

// NFR-01…03, NFR-05 measurements on a project folder (T-9.2): analysis time, the longest
// synchronous slice (batch of 50 files / resolve), save → IR update, cache restore, memory.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createProjectIndex } from '../../src/core/ir/project-index';
import type { FileIR } from '../../src/core/languages/adapter';
import { PythonAdapter } from '../../src/core/languages/python';
import { PYTHON_DEFAULT_EXCLUDE, PYTHON_TEST_GLOBS } from '../../src/core/languages/python/defaults';
import { createParseContext, detectSourceRoots } from '../../src/core/languages/python/modules';
import { createGlobSet } from '../../src/core/util/glob';
import { UmlClassDiagramType } from '../../src/core/diagrams/uml-class';
import { englishLocalizer } from '../../src/core/l10n';

function list(dir: string, base = dir): string[] {
  return readdirSync(dir).sort().flatMap((n) => {
    const full = join(dir, n);
    return statSync(full).isDirectory() ? (n === '.git' ? [] : list(full, base)) : [relative(base, full).split('\\').join('/')];
  });
}

async function main(): Promise<void> {
  const [dir, wasm] = process.argv.slice(2);
  const a = new PythonAdapter();
  await a.init(wasm);
  const t0 = performance.now();
  const ex = createGlobSet([...PYTHON_DEFAULT_EXCLUDE, ...PYTHON_TEST_GLOBS]);
  const paths = list(dir).filter((p) => p.endsWith('.py') && !ex.matches(p));
  const ctx = createParseContext(detectSourceRoots(paths));
  const texts = paths.map((p) => readFileSync(join(dir, p), 'utf8'));
  const tRead = performance.now();
  const files = new Map<string, FileIR>();
  let maxBatch = 0;
  for (let i = 0; i < paths.length; i += 50) {
    const s = performance.now();
    for (let j = i; j < Math.min(i + 50, paths.length); j++) files.set(paths[j], a.parseFile(paths[j], texts[j], ctx));
    maxBatch = Math.max(maxBatch, performance.now() - s);
  }
  const tParse = performance.now();
  const index = createProjectIndex(a, ctx);
  index.setFiles(files);
  const tIndex = performance.now();
  // NFR-03: re-parse the biggest file and update the index.
  let biggest = 0;
  texts.forEach((t, i) => { if (t.length > texts[biggest].length) biggest = i; });
  const u0 = performance.now();
  const reparsed = a.parseFile(paths[biggest], `${texts[biggest]}\n\ndef _pm_added():\n    pass\n`, ctx);
  const u1 = performance.now();
  index.updateFiles([reparsed], []);
  const tUpdate = performance.now() - u0;
  console.error(`biggest file ${paths[biggest]} (${texts[biggest].split('\n').length} lines): parse ${Math.round(u1 - u0)} ms, updateFiles ${Math.round(performance.now() - u1)} ms`);
  const slow: Array<[string, number]> = [];
  for (let i = 0; i < paths.length; i++) { const s0 = performance.now(); a.parseFile(paths[i], texts[i], ctx); slow.push([paths[i], performance.now() - s0]); }
  slow.sort((x, y) => y[1] - x[1]);
  console.error('slowest parses:', slow.slice(0, 5).map(([p2, t]) => `${p2} ${Math.round(t)}ms`).join(', '));
  // NFR-02: cache restore.
  const json = index.serialize();
  const c0 = performance.now();
  const copy = createProjectIndex(a, ctx);
  copy.deserialize(json);
  const tCache = performance.now() - c0;
  // NFR-04 (core part): the biggest module diagram.
  const uml = new UmlClassDiagramType(englishLocalizer);
  let bigModule = '';
  let bigCount = 0;
  for (const el of index.ir.elements.values()) {
    if (el.kind !== 'module') continue;
    const n = (index.ir.children.get(el.id) ?? []).filter((c) => ['class', 'interface'].includes(index.ir.elements.get(c)?.kind ?? '')).length;
    if (n > bigCount) { bigCount = n; bigModule = el.id; }
  }
  const m0 = performance.now();
  const model = uml.buildModel(index.ir, { kind: 'module', fqn: bigModule }, { showDunderMethods: false, showExternalBases: false, showDependencies: false, plural: (n, f) => englishLocalizer.plural(n, f) }, {});
  const tModel = performance.now() - m0;
  if (global.gc) global.gc();
  const heap = process.memoryUsage().heapUsed / 1024 / 1024;
  console.log(JSON.stringify({
    project: dir.split('/').pop(), files: paths.length, elements: index.ir.elements.size, relations: index.ir.relations.length,
    readMs: Math.round(tRead - t0), parseMs: Math.round(tParse - tRead), indexMs: Math.round(tIndex - tParse), totalMs: Math.round(tIndex - t0),
    longestSliceMs: Math.round(Math.max(maxBatch, tIndex - tParse)), saveUpdateMs: Math.round(tUpdate), cacheRestoreMs: Math.round(tCache), cacheMB: +(json.length / 1024 / 1024).toFixed(1),
    biggestModule: `${bigModule} (${bigCount} classes, ${model.nodes.length} nodes)`, modelMs: Math.round(tModel), heapMB: Math.round(heap),
  }));
}

void main();

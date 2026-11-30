// Harness: analyses a project folder and prints its serialized ProjectIR (projectIRToJson) to stdout.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createProjectIndex } from '../../src/core/ir/project-index';
import { projectIRToJson } from '../../src/core/ir/serialize';
import type { FileIR } from '../../src/core/languages/adapter';
import { PythonAdapter } from '../../src/core/languages/python';
import { PYTHON_DEFAULT_EXCLUDE, PYTHON_TEST_GLOBS } from '../../src/core/languages/python/defaults';
import { createParseContext, detectSourceRoots } from '../../src/core/languages/python/modules';
import { createGlobSet } from '../../src/core/util/glob';

function list(dir: string, base = dir): string[] {
  return readdirSync(dir).sort().flatMap((n) => {
    const full = join(dir, n);
    return statSync(full).isDirectory() ? list(full, base) : [relative(base, full).split('\\').join('/')];
  });
}

async function main(): Promise<void> {
  const [dir, wasm] = process.argv.slice(2);
  const a = new PythonAdapter();
  await a.init(wasm);
  const ex = createGlobSet([...PYTHON_DEFAULT_EXCLUDE, ...PYTHON_TEST_GLOBS]);
  const paths = list(dir).filter((p) => p.endsWith('.py') && !ex.matches(p));
  const ctx = createParseContext(detectSourceRoots(paths));
  const files = new Map<string, FileIR>();
  for (const p of paths) files.set(p, a.parseFile(p, readFileSync(join(dir, p), 'utf8'), ctx));
  const index = createProjectIndex(a, ctx);
  index.setFiles(files);
  process.stdout.write(JSON.stringify(projectIRToJson(index.ir)));
}

void main();

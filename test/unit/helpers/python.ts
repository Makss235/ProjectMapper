// Shared helpers for Python analysis tests.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { englishLocalizer } from '../../../src/core/l10n';
import { createProjectIndex, type ProjectIndexImpl } from '../../../src/core/ir/project-index';
import type { FileIR, ParseContext } from '../../../src/core/languages/adapter';
import { PythonAdapter } from '../../../src/core/languages/python';
import { PYTHON_DEFAULT_EXCLUDE, PYTHON_TEST_GLOBS } from '../../../src/core/languages/python/defaults';
import { createParseContext, detectSourceRoots } from '../../../src/core/languages/python/modules';
import { createGlobSet } from '../../../src/core/util/glob';
import { WASM_DIR } from '../setup/global-setup';

let adapter: PythonAdapter | undefined;

export async function pythonAdapter(): Promise<PythonAdapter> {
  if (!adapter) {
    const a = new PythonAdapter(englishLocalizer);
    await a.init(WASM_DIR);
    adapter = a;
  }
  return adapter;
}

export function listFiles(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, base));
    else out.push(relative(base, full).split('\\').join('/'));
  }
  return out;
}

export interface LoadedProject {
  index: ProjectIndexImpl;
  ctx: ParseContext;
  files: Map<string, FileIR>;
}

export interface LoadOptions {
  includeTests?: boolean;
  sourceRoots?: string[];
  exclude?: string[];
}

/** Parses all `.py` files of a folder (with default exclusions) into a ProjectIndex. */
export async function loadProject(dir: string, opts: LoadOptions = {}): Promise<LoadedProject> {
  const a = await pythonAdapter();
  const excluded = createGlobSet([...(opts.exclude ?? PYTHON_DEFAULT_EXCLUDE), ...(opts.includeTests ? [] : PYTHON_TEST_GLOBS)]);
  const paths = listFiles(dir).filter((p) => p.endsWith('.py') && !excluded.matches(p));
  const ctx = createParseContext(detectSourceRoots(paths, { setting: opts.sourceRoots }));
  const files = new Map<string, FileIR>();
  for (const p of paths) files.set(p, a.parseFile(p, readFileSync(join(dir, p), 'utf8'), ctx));
  const index = createProjectIndex(a, ctx, englishLocalizer);
  index.setFiles(files);
  return { index, ctx, files };
}

/** Parses source snippets given as { path: text }. */
export async function loadSources(sources: Record<string, string>, sourceRoots?: string[]): Promise<LoadedProject> {
  const a = await pythonAdapter();
  const paths = Object.keys(sources);
  const ctx = createParseContext(sourceRoots ?? detectSourceRoots(paths));
  const files = new Map<string, FileIR>();
  for (const p of paths) files.set(p, a.parseFile(p, sources[p], ctx));
  const index = createProjectIndex(a, ctx, englishLocalizer);
  index.setFiles(files);
  return { index, ctx, files };
}

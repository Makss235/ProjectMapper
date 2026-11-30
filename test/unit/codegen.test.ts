// §11.3 — codegen golden tests (before.py + ops.json → after.py), py_compile, round-trip (NFR-08).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addedFqn } from '../../src/core/draft/ops';
import type { CodegenOptions } from '../../src/core/languages/adapter';
import { applyTextEdits } from '../../src/core/languages/python/codegen';
import { createParseContext } from '../../src/core/languages/python/modules';
import type { DraftOp } from '../../src/shared/draft';
import { loadSources, pythonAdapter } from './helpers/python';

const FIXTURES = join(__dirname, '../fixtures/codegen');
const cases = readdirSync(FIXTURES).filter((n) => statSync(join(FIXTURES, n)).isDirectory()).sort();

/** A working Python 3 (on Windows `python3` may be the Microsoft Store stub, so try `python` too). */
function findPython(): string | undefined {
  for (const cmd of ['python3', 'python']) {
    try {
      const v = execFileSync(cmd, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      if (/^Python 3\./.test(v.trim())) return cmd;
    } catch {
      // try the next one
    }
  }
  return undefined;
}
const python = findPython();

export async function runCase(dir: string): Promise<{ before: string; after: string; ops: DraftOp[] }> {
  const before = readFileSync(join(dir, 'before.py'), 'utf8');
  const spec = JSON.parse(readFileSync(join(dir, 'ops.json'), 'utf8')) as { ops: DraftOp[]; options?: CodegenOptions };
  const sources: Record<string, string> = { 'm.py': before };
  for (const f of readdirSync(dir)) if (f.endsWith('.py') && f !== 'before.py' && f !== 'after.py') sources[f] = readFileSync(join(dir, f), 'utf8');
  const { index } = await loadSources(sources, ['.']);
  const a = await pythonAdapter();
  const plan = await a.generate(spec.ops, index.ir, { getText: (f) => Promise.resolve(sources[f] ?? ''), eol: (f) => ((sources[f] ?? '').includes('\r\n') ? '\r\n' : '\n') }, spec.options ?? { stubBody: 'pass' });
  expect(plan.edits.every((e) => e.file === 'm.py')).toBe(true);
  return { before, after: applyTextEdits(before, plan.edits), ops: spec.ops };
}

describe('codegen golden (§11.3)', () => {
  for (const name of cases) {
    it(name, async () => {
      const dir = join(FIXTURES, name);
      const { before, after, ops } = await runCase(dir);
      await expect(after).toMatchFileSnapshot(join(dir, 'after.py'));

      // Line endings are preserved (FR-C2.2).
      if (before.includes('\r\n')) expect(after.replace(/\r\n/g, '')).not.toMatch(/\n/);

      // Round-trip (§11.3): added elements are stubs, other elements keep their hashes.
      const a = await pythonAdapter();
      const ctx = createParseContext(['.']);
      const b = a.parseFile('m.py', before, ctx);
      const r = a.parseFile('m.py', after, ctx);
      expect(r.parseOk).toBe(true);
      const touched = new Set<string>();
      for (const op of ops) {
        const fqn = addedFqn(op);
        if (fqn !== undefined) {
          const el = r.elements.find((e) => e.id === fqn);
          expect(el, `${fqn} is generated`).toBeDefined();
          if (op.op === 'addMethod') expect(el?.status).toBe('stub');
          touched.add(fqn);
        }
        for (const key of ['target', 'cls', 'owner'] as const) if (key in op) touched.add((op as Record<string, string>)[key]);
      }
      for (const el of b.elements) {
        if (el.kind === 'module' || [...touched].some((t) => el.id === t || t.startsWith(`${el.id}.`) || el.id.startsWith(`${t}.`))) continue;
        // Instance fields live in method bodies: deleting the method removes them.
        if (el.fieldScope === 'instance' && ops.some((o) => o.op === 'delete' && o.target.startsWith(`${el.parent ?? ''}.`))) continue;
        const now = r.elements.find((e) => e.id === el.id);
        expect(now, `${el.id} still exists`).toBeDefined();
        expect(now?.signatureHash, `${el.id} signature`).toBe(el.signatureHash);
        expect(now?.bodyHash, `${el.id} body`).toBe(el.bodyHash);
      }
    });
  }

  it.skipIf(python === undefined)('every after.py compiles (python -m py_compile)', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pm-codegen-'));
    try {
      for (const name of cases) {
        const file = join(tmp, `${name.replace(/-/g, '_')}.py`);
        writeFileSync(file, readFileSync(join(FIXTURES, name, 'after.py')));
        execFileSync(python as string, ['-m', 'py_compile', file], { stdio: 'pipe' });
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('addModule', () => {
  it('creates a new file with the classes of the draft', async () => {
    const { index } = await loadSources({ 'pkg/__init__.py': '', 'pkg/base.py': 'class Base:\n    pass\n' }, ['.']);
    const a = await pythonAdapter();
    const ops: DraftOp[] = [
      { op: 'addModule', id: 'm1', package: 'pkg', name: 'policy' },
      { op: 'addClass', id: 'c1', module: 'pkg.policy', name: 'Retry', bases: ['pkg.base.Base'] },
      { op: 'addMethod', id: 'x1', owner: 'pkg.policy.Retry', name: 'go', params: [], kind: 'instance' },
    ];
    const plan = await a.generate(ops, index.ir, { getText: () => Promise.resolve(''), eol: () => '\n' }, { stubBody: 'pass' });
    expect(plan.edits).toEqual([]);
    expect(plan.creates).toEqual([{
      file: 'pkg/policy.py', label: 'm1', opId: 'm1',
      contents: 'from pkg.base import Base\n\n\nclass Retry(Base):\n    def go(self):\n        # TODO: Not implemented\n        pass\n',
    }]);
  });
});

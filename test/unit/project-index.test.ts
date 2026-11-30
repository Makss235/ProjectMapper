// §5.4 ProjectIndex: incremental updates, IRChange, FR-A1.8, aggregates (FR-B5.2), elementAt, cache.
import { describe, expect, it } from 'vitest';
import { createProjectIndex } from '../../src/core/ir/project-index';
import { createParseContext } from '../../src/core/languages/python/modules';
import { loadSources, pythonAdapter } from './helpers/python';

const ctx = createParseContext(['.']);

describe('ProjectIndex', () => {
  it('scenario: an error in the class header keeps the previous model (FR-A1.8)', async () => {
    const a = await pythonAdapter();
    const index = createProjectIndex(a, ctx);
    index.setFiles(new Map([['m.py', a.parseFile('m.py', 'class A:\n    def m(self):\n        return 1\n', ctx)]]));
    const change = index.updateFiles([a.parseFile('m.py', 'class A(:\n    def m(self):\n        return 1\n', ctx)], []);
    expect(index.get('m.A.m')).toBeDefined();
    expect(index.get('m')?.hasSyntaxError).toBe(true);
    expect(index.ir.diagnostics.some((d) => d.severity === 'error' && d.file === 'm.py')).toBe(true);
    expect(change.changed).toContain('m');
    // Fixed again → the flag disappears.
    index.updateFiles([a.parseFile('m.py', 'class A:\n    def m(self):\n        return 2\n', ctx)], []);
    expect(index.get('m')?.hasSyntaxError).toBeUndefined();
    expect(index.ir.diagnostics).toEqual([]);
  });

  it('scenario: a saved stub method appears with status stub', async () => {
    const a = await pythonAdapter();
    const { index } = await loadSources({ 'm.py': 'class Session:\n    def get(self):\n        return 1\n' });
    const v = index.ir.version;
    const change = index.updateFiles([a.parseFile('m.py', 'class Session:\n    def get(self):\n        return 1\n\n    def ping(self): pass\n', ctx)], []);
    expect(index.get('m.Session.ping')?.status).toBe('stub');
    expect(change).toEqual({ version: v + 1, added: ['m.Session.ping'], removed: [], changed: ['m', 'm.Session'] });
  });

  it('reports removed files and relation changes', async () => {
    const a = await pythonAdapter();
    const { index } = await loadSources({ 'a.py': 'class A:\n    pass\n', 'b.py': 'from a import A\nclass B(A):\n    pass\n' });
    expect(index.relationsOf('a.A').map((r) => r.id)).toEqual(['inheritance:b.B->a.A']);
    const c1 = index.updateFiles([a.parseFile('b.py', 'from a import A\nclass B:\n    pass\n', ctx)], []);
    expect(c1.changed).toEqual(['a.A', 'b.B']); // import:b->a is unchanged
    const c2 = index.updateFiles([], ['a.py']);
    expect(c2.removed).toEqual(['a', 'a.A']);
    expect(index.ir.relations).toEqual([]);
  });

  it('notifies listeners and survives a failing one', async () => {
    const a = await pythonAdapter();
    const index = createProjectIndex(a, ctx);
    const seen: number[] = [];
    index.onDidChange(() => {
      throw new Error('boom');
    });
    const off = index.onDidChange((c) => seen.push(c.version));
    index.setFiles(new Map([['m.py', a.parseFile('m.py', 'x = 1\n', ctx)]]));
    off();
    index.updateFiles([], ['m.py']);
    expect(seen).toEqual([1]);
  });

  it('aggregates packages over modules and subpackages; abstract methods do not count (FR-B5.2)', async () => {
    const { index } = await loadSources({
      'p/__init__.py': 'def f(): pass\n',
      'p/a.py': 'from abc import ABC, abstractmethod\nclass K(ABC):\n    @abstractmethod\n    def x(self): ...\n    @abstractmethod\n    def y(self): ...\n    def z(self):\n        return 1\n',
      'p/q/b.py': 'def g():\n    return 1\ndef h():\n    pass\n',
    });
    expect(index.get('p.a.K')).toMatchObject({ status: 'implemented', progress: { implemented: 1, total: 1 }, modifiers: { abstract: true } });
    expect(index.get('p.q')).toMatchObject({ kind: 'package', status: 'partial', progress: { implemented: 1, total: 2 } });
    expect(index.get('p')).toMatchObject({ status: 'partial', progress: { implemented: 2, total: 4 } });
    expect(index.get('p.q')?.location.file).toBe('p/q');
    expect(index.childrenOf('p').map((e) => e.id)).toEqual(['p.f', 'p.a', 'p.q']);
    expect(index.childrenOf('').map((e) => e.id)).toEqual(['p']);
  });

  it('elementAt returns the deepest element', async () => {
    const { index } = await loadSources({ 'm.py': 'class A:\n    def m(self):\n        self.x = 1\n\n    def n(self):\n        pass\n' });
    expect(index.elementAt('m.py', 1, 8)?.id).toBe('m.A.m');
    expect(index.elementAt('m.py', 2, 10)?.id).toBe('m.A.x');
    expect(index.elementAt('m.py', 5, 9)?.id).toBe('m.A.n');
    expect(index.elementAt('m.py', 0, 0)?.id).toBe('m.A');
    expect(index.elementAt('other.py', 0, 0)).toBeUndefined();
  });

  it('warns about the same FQN in two files', async () => {
    const { index } = await loadSources({ 'a.py': 'x = 1\n', 'a/__init__.py': '' });
    expect(index.ir.diagnostics.map((d) => d.severity)).toEqual(['warning']);
  });

  it('serialize / deserialize round-trips the IR, incl. syntax error state', async () => {
    const a = await pythonAdapter();
    const { index } = await loadSources({ 'a.py': 'class A:\n    x: int = 1\n', 'b.py': 'from a import A\nclass B(A):\n    def f(self) -> A: ...\n' });
    index.updateFiles([a.parseFile('b.py', 'class B(:\n', ctx)], []);
    const copy = createProjectIndex(a, ctx);
    copy.deserialize(index.serialize());
    expect([...copy.ir.elements.entries()]).toEqual([...index.ir.elements.entries()]);
    expect(copy.ir.relations).toEqual(index.ir.relations);
    expect(copy.ir.diagnostics).toEqual(index.ir.diagnostics);
    expect(copy.get('b')?.hasSyntaxError).toBe(true);
    expect(() => copy.deserialize('{"format":99}')).toThrow();
  });
});

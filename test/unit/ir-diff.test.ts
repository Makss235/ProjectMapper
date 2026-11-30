// FR-B6.3 — irDiff.
import { describe, expect, it } from 'vitest';
import { irDiff, marksForA, marksForB, summarize } from '../../src/core/git/ir-diff';
import { loadSources } from './helpers/python';

describe('irDiff', () => {
  it('added / removed / modified with what, propagated to containers', async () => {
    const a = (await loadSources({ 'p/__init__.py': '', 'p/m.py': 'class A:\n    def f(self):\n        return 1\n    def g(self):\n        return 2\n    def gone(self):\n        pass\n\nclass Same:\n    pass\n' })).index.ir;
    const b = (await loadSources({ 'p/__init__.py': '', 'p/m.py': 'class A:\n    def f(self):\n        return 10\n    def g(self, x):\n        return 2\n    def new(self):\n        pass\n\nclass Same:\n    pass\n' })).index.ir;
    const d = irDiff(a, b);
    expect(d.get('p.m.A.f')).toEqual({ mark: 'modified', what: ['body'] });
    expect(d.get('p.m.A.g')).toEqual({ mark: 'modified', what: ['signature'] });
    expect(d.get('p.m.A.new')).toEqual({ mark: 'added' });
    expect(d.get('p.m.A.gone')).toEqual({ mark: 'removed' });
    expect(d.get('p.m.A')).toMatchObject({ mark: 'modified', removedChildren: ['gone'] });
    expect(d.get('p.m')?.mark).toBe('modified');
    expect(d.get('p')?.mark).toBe('modified');
    expect(d.has('p.m.Same')).toBe(false);
    expect(marksForB(d).get('p.m.A.gone')).toBeUndefined();
    expect(marksForA(d).get('p.m.A.new')).toBeUndefined();
    expect(summarize(d, b, a)).toEqual({ added: 1, removed: 1, modified: 2 });
  });

  it('rename = removed + added', async () => {
    const a = (await loadSources({ 'm.py': 'class Old:\n    pass\n' })).index.ir;
    const b = (await loadSources({ 'm.py': 'class New:\n    pass\n' })).index.ir;
    const d = irDiff(a, b);
    expect(d.get('m.Old')?.mark).toBe('removed');
    expect(d.get('m.New')?.mark).toBe('added');
  });
});

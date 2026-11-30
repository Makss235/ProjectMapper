// FR-B1.1 / T-2.2 — Modules tree: order, items, targeted refresh (against the vscode mock).
import { describe, expect, it } from 'vitest';
import type { EventEmitter } from './mocks/vscode';
import { ModulesTreeProvider } from '../../src/extension/tree/modules-tree';
import { createParseContext } from '../../src/core/languages/python/modules';
import { loadSources, pythonAdapter } from './helpers/python';

const SRC = {
  'pkg/__init__.py': 'class Root:\n    pass\n',
  'pkg/zeta.py': 'def f():\n    pass\n',
  'pkg/alpha.py': 'class A:\n    def m(self):\n        return 1\n    x = 1\n    @property\n    def p(self) -> int:\n        return 1\n    def __init__(self):\n        self.y = 2\n',
  'pkg/sub/b.py': 'class B:\n    pass\n',
};

function fired(tree: ModulesTreeProvider): unknown[] {
  return (tree as unknown as { emitter: EventEmitter<unknown> }).emitter.fired;
}

describe('ModulesTreeProvider', () => {
  it('orders packages, modules, own elements; fields before methods', async () => {
    const { index } = await loadSources(SRC);
    const tree = new ModulesTreeProvider(() => ({ stubColor: 'orange' }));
    tree.setIndex(index);
    expect(tree.getChildren()).toEqual(['pkg']);
    expect(tree.getChildren('pkg')).toEqual(['pkg.sub', 'pkg.alpha', 'pkg.zeta', 'pkg.Root']);
    expect(tree.getChildren('pkg.alpha.A')).toEqual(['pkg.alpha.A.x', 'pkg.alpha.A.p', 'pkg.alpha.A.y', 'pkg.alpha.A.m', 'pkg.alpha.A.__init__']);
  });

  it('builds items with icons, colors, progress and commands', async () => {
    const { index } = await loadSources(SRC);
    const tree = new ModulesTreeProvider(() => ({ stubColor: 'red' }));
    tree.setIndex(index);
    const mod = tree.getTreeItem('pkg.zeta');
    expect(mod).toMatchObject({ label: 'zeta.py', description: '0/1', contextValue: 'pm.module', id: 'pkg.zeta' });
    expect(mod.iconPath).toMatchObject({ id: 'symbol-file', color: { id: 'charts.red' } });
    expect(tree.getTreeItem('pkg.alpha.A.p').iconPath).toMatchObject({ id: 'symbol-property' });
    expect(tree.getTreeItem('pkg.alpha.A.m').iconPath).toMatchObject({ id: 'symbol-method', color: { id: 'charts.green' } });
    expect(tree.getTreeItem('pkg.alpha.A.x').iconPath).toMatchObject({ id: 'symbol-field', color: undefined });
    expect(tree.getTreeItem('pkg.sub.b.B').description).toBeUndefined();
    expect(tree.getTreeItem('pkg').command).toMatchObject({ command: 'projectMapper.openInPanel', arguments: ['pkg'] });
  });

  it('refreshes only the nearest existing ancestors (T-2.2)', async () => {
    const a = await pythonAdapter();
    const ctx = createParseContext(['.']);
    const { index } = await loadSources(SRC);
    const tree = new ModulesTreeProvider(() => ({ stubColor: 'orange' }));
    tree.setIndex(index);
    fired(tree).length = 0;
    index.updateFiles([a.parseFile('pkg/sub/b.py', 'class B:\n    def n(self):\n        pass\n', ctx)], []);
    // B changed (new method, progress) → B itself plus its ancestors whose progress changed.
    expect(fired(tree)).toEqual([['pkg']]);
    fired(tree).length = 0;
    index.updateFiles([a.parseFile('pkg/sub/b.py', 'class B:\n    def n(self):\n        pass\n\n    def o(self):\n        pass\n', ctx)], []);
    expect(fired(tree)).toEqual([['pkg']]);
  });
});

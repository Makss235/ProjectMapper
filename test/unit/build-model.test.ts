// FR-B1.2 — UmlClassDiagramType.buildModel (§11.1 unit/build-model, snapshots *.model.json).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Scope } from '../../src/shared/diagram-model';
import { ModelCache } from '../../src/core/diagrams/model-cache';
import { isModelAffected, nearestExistingScope, parentScope, projectScope, scopeKey, scopeOfElement } from '../../src/core/diagrams/uml-class/levels';
import { createParseContext } from '../../src/core/languages/python/modules';
import { uml, viewOptions } from './helpers/model';
import { loadProject, loadSources, pythonAdapter } from './helpers/python';
import { REQUESTS_DIR } from './setup/global-setup';

const SAMPLE = join(__dirname, '../fixtures/sample-project');
const SNAPSHOTS = join(__dirname, '../fixtures/models');
const snap = (o: unknown): string => `${JSON.stringify(o, null, 2)}\n`;

describe('buildModel — sample project snapshots', () => {
  for (const [name, scope] of [
    ['sample.package', { kind: 'package', fqn: 'shop' }],
    ['sample.module', { kind: 'module', fqn: 'shop.models' }],
    ['sample.class', { kind: 'class', fqn: 'shop.models.Order' }],
    ['sample.selection', { kind: 'selection', fqns: ['shop.models.Order', 'shop.models.Product', 'shop.gone.X'] }],
  ] as Array<[string, Scope]>) {
    it(name, async () => {
      const { index } = await loadProject(SAMPLE);
      const model = uml.buildModel(index.ir, scope, viewOptions(), {});
      await expect(snap(model)).toMatchFileSnapshot(join(SNAPSHOTS, `${name}.model.json`));
    });
  }
});

describe.skipIf(!existsSync(join(REQUESTS_DIR, 'src/requests/sessions.py')))('buildModel — psf/requests acceptance', () => {
  it('scenario: module level', async () => {
    const { index } = await loadProject(REQUESTS_DIR);
    const m = uml.buildModel(index.ir, { kind: 'module', fqn: 'requests.sessions' }, viewOptions(), {});
    const ids = m.nodes.map((n) => n.id);
    expect(ids).toEqual(expect.arrayContaining(['requests.sessions.Session', 'requests.sessions.SessionRedirectMixin']));
    expect(m.edges.map((e) => e.id)).toContain('inheritance:requests.sessions.Session->requests.sessions.SessionRedirectMixin');
    const fns = m.nodes.find((n) => n.id === 'requests.sessions#functions');
    expect(fns?.members?.map((r) => r.text.split('(')[0])).toContain('merge_setting');
    // The repository root also has setup.py and docs/, so the project level is the virtual root.
    expect(m.breadcrumbs.map((b) => b.label)).toEqual(['Project', 'requests', 'sessions.py']);
    expect(m.editable).toBe(true);
  });

  it('scenario: project level like the mockup', async () => {
    const { index } = await loadProject(REQUESTS_DIR);
    const project = projectScope(index.ir);
    expect(project).toEqual({ kind: 'package', fqn: '' }); // requests has setup.py and docs/ at the root
    const m = uml.buildModel(index.ir, { kind: 'package', fqn: 'requests' }, viewOptions(), {});
    const sessions = m.nodes.find((n) => n.id === 'requests.sessions');
    expect(sessions?.chips?.map((c) => c.label)).toEqual(['SessionRedirectMixin', 'Session']);
    expect(sessions?.subtitle).toBe('2 classes');
    expect(m.edges.find((e) => e.id === 'import:requests.sessions->requests.adapters')?.weight).toBeGreaterThan(0);
    expect(m.editable).toBe(false);
    expect(m.edges.every((e) => e.source !== e.target)).toBe(true);
  });

  it('class level shows neighbours as external nodes', async () => {
    const { index } = await loadProject(REQUESTS_DIR);
    const m = uml.buildModel(index.ir, { kind: 'class', fqn: 'requests.exceptions.ConnectionError' }, viewOptions(), {});
    const byKind = (k: string): string[] => m.nodes.filter((n) => n.kind === k).map((n) => n.id).sort();
    expect(byKind('class')).toEqual(['requests.exceptions.ConnectionError']);
    expect(byKind('external')).toEqual([
      'requests.exceptions.ConnectTimeout', 'requests.exceptions.ProxyError', 'requests.exceptions.RequestException', 'requests.exceptions.SSLError',
    ]);
  });
});

describe('member rows', () => {
  it('order, dunders, defaults shortened, static/abstract flags', async () => {
    const { index } = await loadSources({
      'm.py': [
        'from abc import ABC, abstractmethod',
        'class A(ABC):',
        '    x: int = 1',
        '    def __init__(self, a, b="a very long default value", *, c=1):',
        '        self.y = a',
        '    def __repr__(self):',
        '        return ""',
        '    @staticmethod',
        '    def s(v: int, /, w) -> str:',
        '        return ""',
        '    @abstractmethod',
        '    def m(self, *args, **kw) -> None: ...',
        '',
      ].join('\n'),
    });
    const node = uml.buildModel(index.ir, { kind: 'class', fqn: 'm.A' }, viewOptions(), {}).nodes[0];
    expect(node.stereotype).toBe('abstract');
    expect(node.members?.map((r) => `${r.visibility}${r.text}${r.isStatic ? ' $' : ''}${r.isAbstract ? ' *' : ''}${r.typeInferred ? ' ~' : ''}`)).toEqual([
      '+x: int', '+y', '+__init__(a, b=…, *, c=1)', '+s(v: int, /, w) → str $', '+m(*args, **kw) → None *',
    ]);
    const withDunder = uml.buildModel(index.ir, { kind: 'class', fqn: 'm.A' }, viewOptions({ showDunderMethods: true }), {}).nodes[0];
    expect(withDunder.members?.map((r) => r.text)).toContain('__repr__()');
  });

  it('external bases: text on the node, nodes only with showExternalBases', async () => {
    const { index } = await loadSources({ 'm.py': 'class E(Exception):\n    pass\n' });
    const plain = uml.buildModel(index.ir, { kind: 'module', fqn: 'm' }, viewOptions(), {});
    expect(plain.nodes.map((n) => n.id)).toEqual(['m.E']);
    expect(plain.nodes[0].externalBases).toEqual(['Exception']);
    const withExt = uml.buildModel(index.ir, { kind: 'module', fqn: 'm' }, viewOptions({ showExternalBases: true }), {});
    expect(withExt.nodes.map((n) => n.id)).toEqual(['m.E', 'ext:Exception']);
    expect(withExt.edges.map((e) => e.id)).toEqual(['inheritance:m.E->ext:Exception']);
  });

  it('dependencies only with showDependencies; package imports aggregate to subpackages', async () => {
    const { index } = await loadSources({
      'p/__init__.py': '',
      'p/a.py': 'from p.sub.deep.c import C\nfrom p.sub.b import B\nclass A:\n    def f(self, c: C) -> None: ...\n',
      'p/sub/b.py': 'class B:\n    pass\n',
      'p/sub/deep/c.py': 'from p.sub.b import B\nclass C:\n    pass\n',
    });
    expect(uml.buildModel(index.ir, { kind: 'module', fqn: 'p.a' }, viewOptions(), {}).edges).toEqual([]);
    expect(uml.buildModel(index.ir, { kind: 'module', fqn: 'p.a' }, viewOptions({ showDependencies: true }), {}).edges.map((e) => e.id)).toEqual(['dependency:p.a.A->p.sub.deep.c.C']);
    const pkg = uml.buildModel(index.ir, { kind: 'package', fqn: 'p' }, viewOptions(), {});
    expect(pkg.edges).toEqual([{ id: 'import:p.a->p.sub', kind: 'import', source: 'p.a', target: 'p.sub', weight: 2 }]);
    expect(pkg.nodes.find((n) => n.id === 'p.sub')?.chips?.map((c) => c.label)).toEqual(['deep', 'b.py']);
  });
});

describe('levels', () => {
  it('project scope, scope of element, parents, nearest existing scope', async () => {
    const { index } = await loadProject(SAMPLE);
    const ir = index.ir;
    expect(projectScope(ir)).toEqual({ kind: 'package', fqn: 'shop' });
    expect(scopeOfElement(ir, 'shop.models.Order.cancel')).toEqual({ kind: 'class', fqn: 'shop.models.Order' });
    expect(scopeOfElement(ir, 'shop.services.default_service')).toEqual({ kind: 'module', fqn: 'shop.services' });
    expect(parentScope(ir, { kind: 'class', fqn: 'shop.models.Order' })).toEqual({ kind: 'module', fqn: 'shop.models' });
    expect(parentScope(ir, { kind: 'module', fqn: 'shop.models' })).toEqual({ kind: 'package', fqn: 'shop' });
    expect(parentScope(ir, { kind: 'package', fqn: 'shop' })).toBeUndefined();
    expect(nearestExistingScope(ir, { kind: 'class', fqn: 'shop.models.Gone' })).toEqual({ kind: 'module', fqn: 'shop.models' });
    expect(scopeKey({ kind: 'selection', fqns: ['b', 'a'] })).toBe(scopeKey({ kind: 'selection', fqns: ['a', 'b'] }));
  });

  it('isModelAffected', async () => {
    const a = await pythonAdapter();
    const ctx = createParseContext(['.']);
    const { index } = await loadSources({ 'a.py': 'class A:\n    pass\n', 'b.py': 'class B:\n    pass\n' });
    const model = uml.buildModel(index.ir, { kind: 'module', fqn: 'a' }, viewOptions(), {});
    expect(isModelAffected(model, index.updateFiles([a.parseFile('b.py', 'class B:\n    x = 1\n', ctx)], []))).toBe(false);
    expect(isModelAffected(model, index.updateFiles([a.parseFile('a.py', 'class A:\n    x = 1\n', ctx)], []))).toBe(true);
    expect(isModelAffected(model, index.updateFiles([a.parseFile('a.py', 'class A:\n    x = 1\nclass N:\n    pass\n', ctx)], []))).toBe(true);
  });
});

describe('ModelCache', () => {
  it('is an LRU of 20 entries', async () => {
    const { index } = await loadSources({ 'a.py': 'class A:\n    pass\n' });
    const cache = new ModelCache();
    let builds = 0;
    const key = (i: number) => ({ scopeKey: `module:${i}`, irVersion: index.ir.version, draftVersion: 0, gitVersion: 0, notesVersion: 0, optionsHash: '' });
    const build = () => {
      builds++;
      return uml.buildModel(index.ir, { kind: 'module', fqn: 'a' }, viewOptions(), {});
    };
    for (let i = 0; i < 25; i++) cache.get(key(i), build);
    expect(cache.entries).toBe(20);
    cache.get(key(24), build);
    expect(builds).toBe(25);
    cache.get(key(0), build);
    expect(builds).toBe(26);
  });
});

// FR-C1.2–C1.5, FR-C3 — draft manager, overlay, conflicts; FR-C1.3 — validation.
import { describe, expect, it } from 'vitest';
import { DraftManagerImpl } from '../../src/core/draft/draft-manager';
import { englishLocalizer } from '../../src/core/l10n';
import { createParseContext } from '../../src/core/languages/python/modules';
import type { DraftOp } from '../../src/shared/draft';
import type { ProjectIR } from '../../src/shared/ir';
import { parseParamsText, paramsSource } from '../../src/shared/params-text';
import { uml, viewOptions } from './helpers/model';
import { loadSources, pythonAdapter } from './helpers/python';

const SRC = {
  'm.py': [
    'from abc import ABC, abstractmethod',
    'class Base:',
    '    pass',
    'class Session(Base):',
    '    timeout = 10',
    '    def __init__(self):',
    '        self.headers = {}',
    '    def send(self, r):',
    '        return r',
    '    def todo(self, a):',
    '        pass',
    '',
  ].join('\n'),
};

async function setup(): Promise<{ ir: ProjectIR; dm: DraftManagerImpl }> {
  const a = await pythonAdapter();
  const { index } = await loadSources(SRC);
  const dm = new DraftManagerImpl(undefined, { validate: (op, ir, d) => a.validate(op, ir, d), l10n: englishLocalizer });
  return { ir: index.ir, dm };
}

const method = (id: string, owner: string, name: string, extra: Partial<Extract<DraftOp, { op: 'addMethod' }>> = {}): DraftOp => ({ op: 'addMethod', id, owner, name, params: [], kind: 'instance', ...extra });

describe('params text', () => {
  it('parses and renders parameter lists', () => {
    expect(parseParamsText('self, a, b: int = 0, *args: str, c, **kw')).toEqual([
      { name: 'a', kind: 'positional' }, { name: 'b', type: 'int', default: '0', kind: 'positional' },
      { name: 'args', type: 'str', kind: 'varargs' }, { name: 'c', kind: 'keyword-only' }, { name: 'kw', kind: 'kwargs' },
    ]);
    expect(parseParamsText('a, /, b, *, c=dict(x=1, y=2)')).toEqual([
      { name: 'a', kind: 'positional-only' }, { name: 'b', kind: 'positional' }, { name: 'c', default: 'dict(x=1, y=2)', kind: 'keyword-only' },
    ]);
    expect(paramsSource(parseParamsText('a, /, b: dict[str, int] = {}, *, c'))).toBe('a, /, b: dict[str, int] = {}, *, c');
  });
});

describe('validate (FR-C1.3)', () => {
  it('scenario: wrong name — a Python keyword', async () => {
    const { ir, dm } = await setup();
    const r = dm.add(method('1', 'm.Session', 'class'), ir);
    expect(r.errors).toEqual(['"class" is a Python keyword']);
    expect(dm.draft.ops).toEqual([]);
  });

  it('scenario: deleting an instance field is forbidden', async () => {
    const { ir, dm } = await setup();
    const r = dm.add({ op: 'delete', id: '1', target: 'm.Session.headers' }, ir);
    expect(r.errors[0]).toMatch(/instance field/i);
    expect(dm.draft.ops).toEqual([]);
  });

  it('identifiers, duplicates (fields and methods share a namespace), params, conventions', async () => {
    const { ir, dm } = await setup();
    expect(dm.add(method('1', 'm.Session', '9x'), ir).errors[0]).toMatch(/not a valid Python identifier/);
    expect(dm.add(method('2', 'm.Session', 'timeout'), ir).errors[0]).toMatch(/already taken/);
    expect(dm.add(method('3', 'm.Session', 'go', { params: [{ name: 'a', default: '1', kind: 'positional' }, { name: 'b', kind: 'positional' }] }), ir).errors[0]).toMatch(/without a default value/);
    expect(dm.add(method('4', 'm.Session', 'go', { params: [{ name: 'a', default: '(', kind: 'positional' }] }), ir).errors[0]).toMatch(/syntax error/);
    expect(dm.add(method('5', 'm.Session', 'GoFast'), ir)).toEqual({ errors: [], warnings: ['Method and field names are usually snake_case'] });
    expect(dm.add({ op: 'addClass', id: '6', module: 'm', name: 'lower', bases: [] }, ir).warnings).toEqual(['Class names are usually CapWords']);
    expect(dm.add(method('7', 'm.lower', 'go_fast'), ir).errors).toEqual([]);
    expect(dm.add(method('8', 'm.lower', 'go_fast'), ir).errors[0]).toMatch(/already taken/);
  });

  it('inheritance cycles, missing bases, forbidden targets, warnings for deletes', async () => {
    const { ir, dm } = await setup();
    expect(dm.add({ op: 'addBase', id: '1', cls: 'm.Base', base: 'm.Session' }, ir).errors[0]).toMatch(/cycle/);
    expect(dm.add({ op: 'addBase', id: '2', cls: 'm.Base', base: 'm.Base' }, ir).errors[0]).toMatch(/cycle/);
    expect(dm.add({ op: 'addBase', id: '3', cls: 'm.Base', base: 'm.Nope' }, ir).errors[0]).toMatch(/not found/);
    expect(dm.add({ op: 'changeSignature', id: '4', target: 'm.Session.send', params: [] }, ir).errors[0]).toMatch(/stub/);
    expect(dm.add({ op: 'changeSignature', id: '5', target: 'm.Session.todo', params: [{ name: 'b', kind: 'positional' }] }, ir).errors).toEqual([]);
    expect(dm.add({ op: 'rename', id: '6', target: 'm', newName: 'x' }, ir).errors[0]).toMatch(/cannot be renamed/);
    expect(dm.add({ op: 'delete', id: '7', target: 'm.Session' }, ir).warnings).toEqual(['3 lines of implementation will be deleted'.replace('3', String(ir.elements.get('m.Session')!.location.range.endLine - ir.elements.get('m.Session')!.location.range.startLine + 1))]);
  });
});

describe('DraftManager (FR-C1.2, FR-C1.4)', () => {
  it('operations on draft elements change their add-operation', async () => {
    const { ir, dm } = await setup();
    dm.add({ op: 'addClass', id: 'c', module: 'm', name: 'Retry', bases: [] }, ir);
    dm.add(method('x', 'm.Retry', 'go'), ir);
    dm.add({ op: 'addField', id: 'f', owner: 'm.Retry', name: 'n', type: 'int' }, ir);
    dm.add({ op: 'rename', id: 'r', target: 'm.Retry', newName: 'RetryPolicy' }, ir);
    expect(dm.draft.ops.map((o) => [o.op, 'name' in o ? o.name : '', 'owner' in o ? o.owner : ''])).toEqual([
      ['addClass', 'RetryPolicy', ''], ['addMethod', 'go', 'm.RetryPolicy'], ['addField', 'n', 'm.RetryPolicy'],
    ]);
    dm.add({ op: 'changeSignature', id: 's', target: 'm.RetryPolicy.go', params: [{ name: 'a', kind: 'positional' }], returns: 'int' }, ir);
    dm.add({ op: 'changeFieldType', id: 't', target: 'm.RetryPolicy.n', type: 'float' }, ir);
    expect(dm.draft.ops[1]).toMatchObject({ params: [{ name: 'a' }], returns: 'int' });
    expect(dm.draft.ops[2]).toMatchObject({ type: 'float' });
    dm.add({ op: 'delete', id: 'd', target: 'm.RetryPolicy' }, ir);
    expect(dm.draft.ops).toEqual([]);
  });

  it('delete fills expected hashes; undo / redo; remove; discardAll', async () => {
    const { ir, dm } = await setup();
    dm.add({ op: 'delete', id: 'd', target: 'm.Session.todo' }, ir);
    expect(dm.draft.ops[0]).toMatchObject({ expectBodyHash: ir.elements.get('m.Session.todo')?.bodyHash, expectSignatureHash: ir.elements.get('m.Session.todo')?.signatureHash });
    dm.add(method('x', 'm.Session', 'ping'), ir);
    dm.undo();
    expect(dm.draft.ops.map((o) => o.id)).toEqual(['d']);
    expect(dm.draft.redo.map((o) => o.id)).toEqual(['x']);
    dm.redo();
    expect(dm.draft.ops.map((o) => o.id)).toEqual(['d', 'x']);
    dm.remove('d');
    expect(dm.draft.ops.map((o) => o.id)).toEqual(['x']);
    dm.discardAll();
    expect(dm.draft.ops).toEqual([]);
    dm.undo();
    expect(dm.draft.ops.map((o) => o.id)).toEqual(['x']);
  });

  it('views: labels, files, kinds', async () => {
    const { ir, dm } = await setup();
    dm.add(method('x', 'm.Session', 'retry_later', { params: [{ name: 'delay', type: 'float', kind: 'positional' }], returns: 'None' }), ir);
    dm.add({ op: 'delete', id: 'd', target: 'm.Session.todo' }, ir);
    expect(dm.views(ir)).toEqual([
      { opId: 'x', file: 'm.py', label: '+ method Session.retry_later', kind: 'added', targetFqn: 'm.Session.retry_later' },
      { opId: 'd', file: 'm.py', label: '− method Session.todo', kind: 'deleted', targetFqn: 'm.Session.todo' },
    ]);
  });
});

describe('overlay in the model (FR-C1.5)', () => {
  it('scenario: a method added to the draft is drawn with the added mark', async () => {
    const { ir, dm } = await setup();
    dm.add(method('x', 'm.Session', 'retry_later', { params: [{ name: 'delay', type: 'float', kind: 'positional' }], returns: 'None' }), ir);
    dm.add({ op: 'delete', id: 'd', target: 'm.Session.todo' }, ir);
    dm.add({ op: 'addClass', id: 'c', module: 'm', name: 'Retry', bases: ['m.Base'] }, ir);
    const model = uml.buildModel(ir, { kind: 'module', fqn: 'm' }, viewOptions(), { overlay: dm.overlay(ir) });
    const session = model.nodes.find((n) => n.id === 'm.Session');
    expect(session?.members?.find((r) => r.id === 'm.Session.retry_later')).toMatchObject({ text: 'retry_later(delay: float) → None', status: 'stub', draft: 'added' });
    expect(session?.members?.find((r) => r.id === 'm.Session.todo')?.draft).toBe('deleted');
    expect(model.nodes.find((n) => n.id === 'm.Retry')?.draft).toBe('added');
    expect(model.edges.find((e) => e.id === 'inheritance:m.Retry->m.Base')?.draft).toBe('added');
  });
});

describe('conflicts and reconcile (FR-C3, FR-C2.5)', () => {
  it('scenario: the class is deleted in the code while the draft has a method for it', async () => {
    const a = await pythonAdapter();
    const ctx = createParseContext(['.']);
    const { index } = await loadSources(SRC);
    const dm = new DraftManagerImpl(undefined, { validate: (op, ir, d) => a.validate(op, ir, d), l10n: englishLocalizer });
    dm.add(method('x', 'm.Session', 'ping'), index.ir);
    dm.add({ op: 'delete', id: 'd', target: 'm.Session.todo' }, index.ir);
    index.updateFiles([a.parseFile('m.py', 'class Base:\n    pass\n', ctx)], []);
    const conflicts = dm.conflicts(index.ir);
    expect(conflicts.map((c) => [c.opId, c.kind])).toEqual([['x', 'owner-missing'], ['d', 'target-missing']]);
    // `delete` whose target disappeared is already applied → removed by reconcile.
    expect(dm.reconcile(index.ir as ProjectIR)).toEqual(['d']);
    expect(dm.overlay(index.ir as ProjectIR).marks.get('m.Session.ping')).toBe('conflict');
  });

  it('target-changed and already-exists', async () => {
    const a = await pythonAdapter();
    const ctx = createParseContext(['.']);
    const { index } = await loadSources(SRC);
    const dm = new DraftManagerImpl(undefined, { validate: (op, ir, d) => a.validate(op, ir, d), l10n: englishLocalizer });
    dm.add({ op: 'delete', id: 'd', target: 'm.Session.send' }, index.ir);
    dm.add(method('x', 'm.Session', 'ping'), index.ir);
    index.updateFiles([a.parseFile('m.py', SRC['m.py'].replace('return r', 'return r + 1') + '    def ping(self):\n        return 0\n', ctx)], []);
    expect(dm.conflicts(index.ir as ProjectIR).map((c) => [c.opId, c.kind])).toEqual([['d', 'target-changed'], ['x', 'already-exists']]);
    expect(dm.reconcile(index.ir as ProjectIR)).toEqual(['x']);
  });
});

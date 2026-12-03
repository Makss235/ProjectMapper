import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { UmlClassDiagramType } from '../../src/core/diagrams/uml-class';
import { createProjectIndex, deserializeIndexedFile, serializeIndexedFile } from '../../src/core/ir/project-index';
import { WorkspaceAdapter } from '../../src/core/languages/workspace';
import { createParseContext } from '../../src/core/languages/python/modules';
import { englishLocalizer } from '../../src/core/l10n';

const adapter = new WorkspaceAdapter();
const ctx = createParseContext(['.']);
const paths = ['include/device.h', 'src/device.c', 'include/widget.h', 'src/widget.cpp'];
const fixture = (path: string): string => readFileSync(`test/fixtures/native-project/${path}`, 'utf8');

beforeAll(async () => { await adapter.init('.cache/wasm'); });

function build() {
  const index = createProjectIndex(adapter, ctx);
  index.setFiles(new Map(paths.map((path) => [path, adapter.parseFile(path, fixture(path), ctx)])));
  return index;
}

describe('C and C++ source diagrams', () => {
  it('distinguishes a C++ .h from a C header and indexes both source files', () => {
    const index = build();
    expect(index.entries().get('include/device.h')?.fileIR.native?.language).toBe('c');
    expect(index.entries().get('include/widget.h')?.fileIR.native?.language).toBe('cpp');
    expect(index.ir.diagnostics).toEqual([]);
    expect(index.ir.language).toBe('mixed');
    expect(index.get('include.device#h.Device')).toMatchObject({ nativeKind: 'struct' });
    expect(index.get('include.device#h.DeviceState')).toMatchObject({ nativeKind: 'enum' });
    expect(index.get('include.device#h.Device.poll')).toMatchObject({ kind: 'field' });
    expect([...index.ir.elements.values()].find((e) => e.name === 'device_reset' && e.location.file === 'src/device.c')).toMatchObject({ status: 'implemented' });
    expect(index.ir.relations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'import:src.device#c->include.device#h' }),
      expect.objectContaining({ id: 'inheritance:include.widget#h.ui.Widget->include.widget#h.ui.Drawable' }),
      expect.objectContaining({ id: 'association:include.widget#h.ui.Widget->include.device#h.Device#device', multiplicity: '0..1' }),
      expect.objectContaining({ id: 'association:include.widget#h.ui.Widget->include.device#h.DeviceState#states', multiplicity: '*' }),
    ]));
  });

  it('links distinct overloads to their out-of-line definitions and preserves metadata in cache', () => {
    const index = build();
    const widget = 'include.widget#h.ui.Widget';
    const methods = index.childrenOf(widget).filter((e) => e.kind === 'method');
    expect(methods.map((e) => e.name)).toEqual(['draw', 'set', 'set']);
    expect(methods.map((e) => e.status)).toEqual(['implemented', 'implemented', 'implemented']);
    expect(methods[0].nativeQualifiers).toBe('const');
    expect(new Set(methods.map((e) => e.id)).size).toBe(3);
    const cache = new Map([...index.entries()].map(([path, entry]) => [path, deserializeIndexedFile(serializeIndexedFile(entry))]));
    const restored = createProjectIndex(adapter, ctx);
    restored.restore(cache);
    expect(restored.ir.relations).toEqual(index.ir.relations);
    restored.updateFiles([], ['src/widget.cpp']);
    expect(restored.childrenOf(widget).filter((e) => e.kind === 'method').map((e) => e.status)).toEqual(['stub', 'stub', 'stub']);
  });

  it('builds native diagrams with file names and leaves Python diagram editing available', () => {
    const index = build();
    index.updateFiles([adapter.parseFile('helpers.py', 'class Helper:\n    pass\n', ctx)], []);
    const uml = new UmlClassDiagramType(englishLocalizer);
    const opts = { showDunderMethods: false, showExternalBases: true, showDependencies: true, plural: (n: number) => String(n) };
    const widget = uml.buildModel(index.ir, { kind: 'module', fqn: 'include.widget#h' }, opts, {});
    expect(widget.title).toBe('widget.h');
    expect(widget.editable).toBe(false);
    expect(widget.nodes.some((n) => n.fqn === 'include.widget#h.ui.Widget')).toBe(true);
    expect(uml.buildModel(index.ir, { kind: 'module', fqn: 'helpers' }, opts, {}).editable).toBe(true);
    expect(adapter.validate({ op: 'delete', id: 'x', target: 'include.widget#h.ui.Widget' }, index.ir, { version: 1, createdAt: '', ops: [], redo: [] }).errors).not.toEqual([]);
  });
});

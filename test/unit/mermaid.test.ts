// FR-D1.1 — Mermaid export.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { escapeLabel, genericToTilde, toMermaidMarkdown } from '../../src/core/diagrams/uml-class/mermaid';
import { uml, viewOptions } from './helpers/model';
import { loadProject, loadSources } from './helpers/python';
import { REQUESTS_DIR } from './setup/global-setup';

const SAMPLE = join(__dirname, '../fixtures/sample-project');

describe('toMermaid', () => {
  it('module level → classDiagram with members, stereotypes and edges', async () => {
    const { index } = await loadProject(SAMPLE);
    const text = uml.toMermaid(uml.buildModel(index.ir, { kind: 'module', fqn: 'shop.models' }, viewOptions(), {}), { colorByStatus: false });
    await expect(text).toMatchFileSnapshot(join(__dirname, '../fixtures/mermaid/sample.module.mmd'));
    expect(text).toContain('Priced <|.. Product');
    expect(text).toContain('Order --> "0..1" Product : product');
    expect(text).toContain('+items: list~Product~');
    expect(text).toContain('<<interface>>');
    expect(text).toContain('+price() float*');
  });

  it('package level → flowchart with subgraphs and dashed imports', async () => {
    const { index } = await loadSources({ 'p/__init__.py': '', 'p/a.py': 'from p.sub.b import B\n', 'p/sub/b.py': 'class B:\n    pass\n' });
    const text = uml.toMermaid(uml.buildModel(index.ir, { kind: 'package', fqn: 'p' }, viewOptions(), {}), { colorByStatus: true });
    await expect(text).toMatchFileSnapshot(join(__dirname, '../fixtures/mermaid/package.mmd'));
    expect(text).toBe([
      'flowchart LR',
      '  subgraph n0["sub"]',
      '    n1["b.py"]',
      '  end',
      '  n2["a.py"]',
      '  n2 -.-> n0',
      '',
    ].join('\n'));
  });

  it('escapes names, generics and labels; static and colorByStatus', async () => {
    const { index } = await loadSources({ 'm.py': 'class Outer:\n    class Inner:\n        @staticmethod\n        def s(x="a:b") -> dict[str, int]:\n            return {}\n' });
    const text = uml.toMermaid(uml.buildModel(index.ir, { kind: 'module', fqn: 'm' }, viewOptions(), {}), { colorByStatus: true });
    await expect(text).toMatchFileSnapshot(join(__dirname, '../fixtures/mermaid/escapes.mmd'));
    expect(text).toContain('class `Outer.Inner` {');
    expect(text).toContain('+s(x=#quot;a:b#quot;) dict~str, int~$');
    expect(text).toContain('classDef implemented');
    expect(text).toContain('class `Outer.Inner`:::implemented');
    expect(escapeLabel('a "b": c')).toBe('a #quot;b#quot;#58; c');
    expect(genericToTilde('Generic[T]')).toBe('Generic~T~');
    expect(toMermaidMarkdown('classDiagram\n')).toBe('```mermaid\nclassDiagram\n```\n');
  });

  it.skipIf(!existsSync(join(REQUESTS_DIR, 'src/requests/sessions.py')))('scenario: requests sessions.py', async () => {
    const { index } = await loadProject(REQUESTS_DIR);
    const text = uml.toMermaid(uml.buildModel(index.ir, { kind: 'module', fqn: 'requests.sessions' }, viewOptions(), {}), { colorByStatus: false });
    expect(text.startsWith('classDiagram\n')).toBe(true);
    expect(text).toContain('class Session {');
    expect(text).toContain('class SessionRedirectMixin {');
    expect(text).toContain('SessionRedirectMixin <|-- Session');
    // Files for the mmdc check in CI (T-5.6): several levels of a real project.
    const out = join(__dirname, '../../.cache/mermaid');
    mkdirSync(out, { recursive: true });
    for (const scope of [
      { kind: 'module', fqn: 'requests.sessions' }, { kind: 'module', fqn: 'requests.models' }, { kind: 'module', fqn: 'requests.exceptions' },
      { kind: 'class', fqn: 'requests.adapters.HTTPAdapter' }, { kind: 'package', fqn: 'requests' }, { kind: 'package', fqn: '' },
    ] as const) {
      const m = uml.buildModel(index.ir, scope, viewOptions({ showDependencies: true }), {});
      writeFileSync(join(out, `requests-${m.scopeKey.replace(/[^a-z0-9.]+/gi, '_')}.mmd`), uml.toMermaid(m, { colorByStatus: true }));
    }
  });
});

// T-0.11: the mock DiagramModel files used to develop the webview must be valid DiagramModel objects.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DiagramModel } from '../../src/shared/diagram-model';
import { isScope } from '../../src/extension/panel/protocol-guards';

const NODE_KINDS = ['package', 'module', 'class', 'interface', 'module-functions', 'external', 'missing'];
const STATUSES = ['implemented', 'stub', 'abstract', 'partial', 'none'];
const EDGE_KINDS = ['inheritance', 'realization', 'association', 'dependency', 'import'];
const LEVELS = ['package', 'module', 'class', 'custom', 'selection'];
const GIT = [undefined, 'added', 'modified', 'removed'];
const DRAFT = [undefined, 'added', 'deleted', 'changed', 'conflict'];

function load(name: string): DiagramModel {
  return JSON.parse(readFileSync(join(__dirname, '../fixtures/mock', name), 'utf8')) as DiagramModel;
}

function validate(m: DiagramModel): string[] {
  const errors: string[] = [];
  if (m.diagramType !== 'uml-class') errors.push('diagramType');
  if (!isScope(m.scope)) errors.push('scope');
  if (!LEVELS.includes(m.level)) errors.push('level');
  if (typeof m.scopeKey !== 'string' || !m.scopeKey.startsWith(`${m.scope.kind}:`)) errors.push('scopeKey');
  if (typeof m.title !== 'string' || m.title === '') errors.push('title');
  if (typeof m.irVersion !== 'number' || typeof m.editable !== 'boolean') errors.push('irVersion/editable');
  for (const b of m.breadcrumbs) if (typeof b.label !== 'string' || !isScope(b.scope)) errors.push('breadcrumb');
  const ids = new Set<string>();
  for (const n of m.nodes) {
    if (ids.has(n.id)) errors.push(`duplicate node ${n.id}`);
    ids.add(n.id);
    if (!NODE_KINDS.includes(n.kind)) errors.push(`node kind ${n.id}`);
    if (!STATUSES.includes(n.status)) errors.push(`node status ${n.id}`);
    if (typeof n.navigable !== 'boolean') errors.push(`navigable ${n.id}`);
    if (!GIT.includes(n.git) || !DRAFT.includes(n.draft)) errors.push(`marks ${n.id}`);
    for (const r of n.members ?? []) {
      if (!['field', 'method'].includes(r.section) || !['+', '#', '-'].includes(r.visibility)) errors.push(`row ${r.id}`);
      if (!STATUSES.includes(r.status) || !GIT.includes(r.git) || !DRAFT.includes(r.draft)) errors.push(`row marks ${r.id}`);
    }
    for (const c of n.chips ?? []) if (!STATUSES.includes(c.status)) errors.push(`chip ${c.id}`);
  }
  const edgeIds = new Set<string>();
  for (const e of m.edges) {
    if (edgeIds.has(e.id)) errors.push(`duplicate edge ${e.id}`);
    edgeIds.add(e.id);
    if (!EDGE_KINDS.includes(e.kind)) errors.push(`edge kind ${e.id}`);
    if (!ids.has(e.source) || !ids.has(e.target)) errors.push(`dangling edge ${e.id}`);
  }
  return errors;
}

describe('mock DiagramModel fixtures', () => {
  it('module level: requests.sessions', () => {
    const m = load('requests-sessions.model.json');
    expect(validate(m)).toEqual([]);
    expect(m.level).toBe('module');
    expect(m.nodes.map((n) => n.label)).toEqual(expect.arrayContaining(['Session', 'SessionRedirectMixin']));
    expect(m.edges.some((e) => e.kind === 'inheritance' && e.source === 'requests.sessions.Session')).toBe(true);
  });

  it('package level: requests', () => {
    const m = load('requests.package.model.json');
    expect(validate(m)).toEqual([]);
    expect(m.level).toBe('package');
    expect(m.editable).toBe(false);
    expect(m.nodes.every((n) => n.kind === 'module' || n.kind === 'package')).toBe(true);
    expect(m.edges.every((e) => e.kind === 'import')).toBe(true);
  });
});

// §5.4 — How the draft changes the view of a diagram (FR-C1.5).
import type { DraftMark } from '../../shared/diagram-model';
import type { Draft, DraftConflict } from '../../shared/draft';
import type { FQN, IRElement, IRRelation, ProjectIR } from '../../shared/ir';
import { visibilityOf } from '../languages/python/modules';
import { join } from './ops';

export interface DraftOverlay {
  version: number;                        // растёт при каждом изменении черновика
  added: IRElement[];                     // синтетические элементы черновика (status = 'stub' для методов/функций)
  deleted: Set<FQN>;
  changed: Map<FQN, Partial<IRElement>>;  // rename / changeSignature / changeFieldType
  addedRelations: IRRelation[];           // addBase
  removedRelations: Set<string>;          // id связей (removeBase, удаление классов)
  marks: Map<FQN, DraftMark>;
}

// ── Implementation ──────────────────────────────────────────────────────────

const ZERO = { startLine: 0, startCol: 0, endLine: 0, endCol: 0 };

function synthetic(id: FQN, kind: IRElement['kind'], parent: FQN | undefined, file: string): IRElement {
  const name = id.slice(id.lastIndexOf('.') + 1);
  const el: IRElement = { id, kind, name, location: { file, range: ZERO, nameRange: ZERO }, visibility: visibilityOf(name), modifiers: {}, decorators: [], status: kind === 'method' || kind === 'function' ? 'stub' : 'none' };
  if (parent !== undefined && parent !== '') el.parent = parent;
  return el;
}

/** FR-C1.5: how the draft changes the view. `conflicts` mark their targets with `conflict`. */
export function buildOverlay(draft: Readonly<Draft>, ir: Readonly<ProjectIR>, conflicts: readonly DraftConflict[], version: number): DraftOverlay {
  const o: DraftOverlay = { version, added: [], deleted: new Set(), changed: new Map(), addedRelations: [], removedRelations: new Set(), marks: new Map() };
  const addedById = new Map<FQN, IRElement>();
  const fileOf = (fqn: FQN): string => ir.elements.get(fqn)?.location.file ?? addedById.get(fqn)?.location.file ?? '';
  const conflictOps = new Set(conflicts.map((c) => c.opId));
  const mark = (fqn: FQN, m: DraftMark, opId: string): void => {
    o.marks.set(fqn, conflictOps.has(opId) ? 'conflict' : m);
  };
  for (const op of draft.ops) {
    switch (op.op) {
      case 'addModule': {
        const pkg = ir.elements.get(op.package);
        const folder = pkg ? (pkg.location.file.endsWith('__init__.py') ? pkg.location.file.slice(0, -'/__init__.py'.length) : pkg.location.file) : op.package.split('.').join('/');
        const el = synthetic(join(op.package, op.name), 'module', op.package, `${folder === '.' || folder === '' ? '' : `${folder}/`}${op.name}.py`);
        addedById.set(el.id, el);
        o.added.push(el);
        mark(el.id, 'added', op.id);
        break;
      }
      case 'addClass': {
        const el = synthetic(join(op.module, op.name), 'class', op.module, fileOf(op.module));
        if (op.description) el.description = op.description;
        addedById.set(el.id, el);
        o.added.push(el);
        mark(el.id, 'added', op.id);
        for (const b of op.bases) {
          const kind = ir.elements.get(b)?.kind === 'interface' ? 'realization' : 'inheritance';
          o.addedRelations.push({ id: `${kind}:${el.id}->${b}`, kind, from: el.id, to: b });
        }
        break;
      }
      case 'addMethod': {
        const el = synthetic(join(op.owner, op.name), 'method', op.owner, fileOf(op.owner));
        el.params = op.params.map((p) => ({ ...p }));
        if (op.returns) el.returnType = op.returns;
        if (op.kind === 'static') el.modifiers.static = true;
        if (op.kind === 'class') el.modifiers.classMethod = true;
        if (op.async) el.modifiers.async = true;
        if (op.description) el.description = op.description;
        addedById.set(el.id, el);
        o.added.push(el);
        mark(el.id, 'added', op.id);
        break;
      }
      case 'addField': {
        const el = synthetic(join(op.owner, op.name), 'field', op.owner, fileOf(op.owner));
        el.fieldScope = 'class';
        if (op.type) el.type = op.type;
        addedById.set(el.id, el);
        o.added.push(el);
        mark(el.id, 'added', op.id);
        break;
      }
      case 'addBase': {
        const kind = (ir.elements.get(op.base)?.kind ?? addedById.get(op.base)?.kind) === 'interface' ? 'realization' : 'inheritance';
        o.addedRelations.push({ id: `${kind}:${op.cls}->${op.base}`, kind, from: op.cls, to: op.base });
        if (!o.marks.has(op.cls)) mark(op.cls, 'changed', op.id);
        break;
      }
      case 'removeBase':
        for (const kind of ['inheritance', 'realization']) o.removedRelations.add(`${kind}:${op.cls}->${op.base}`);
        if (!o.marks.has(op.cls)) mark(op.cls, 'changed', op.id);
        break;
      case 'delete': {
        o.deleted.add(op.target);
        mark(op.target, 'deleted', op.id);
        for (const r of ir.relations) if (r.from === op.target || r.to === op.target) o.removedRelations.add(r.id);
        break;
      }
      case 'rename': {
        o.changed.set(op.target, { ...(o.changed.get(op.target) ?? {}), name: op.newName });
        mark(op.target, 'changed', op.id);
        break;
      }
      case 'changeSignature': {
        o.changed.set(op.target, { ...(o.changed.get(op.target) ?? {}), params: op.params.map((p) => ({ ...p })), returnType: op.returns });
        mark(op.target, 'changed', op.id);
        break;
      }
      case 'changeFieldType': {
        o.changed.set(op.target, { ...(o.changed.get(op.target) ?? {}), type: op.type, typeInferred: false });
        mark(op.target, 'changed', op.id);
        break;
      }
    }
  }
  return o;
}

/**
 * IR with the overlay applied (added elements appended to their parents, changes merged,
 * relations added). Deleted elements stay — they are drawn with the `deleted` mark.
 */
export function overlaidIr(ir: Readonly<ProjectIR>, o: DraftOverlay): ProjectIR {
  if (o.added.length === 0 && o.changed.size === 0 && o.addedRelations.length === 0) return ir;
  const elements = new Map(ir.elements);
  const children = new Map([...ir.children].map(([k, v]) => [k, [...v]]));
  for (const el of o.added) {
    if (elements.has(el.id)) continue;
    elements.set(el.id, el);
    const p = el.parent ?? '';
    const list = children.get(p) ?? [];
    list.push(el.id);
    children.set(p, list);
  }
  for (const [fqn, patch] of o.changed) {
    const el = elements.get(fqn);
    if (el) elements.set(fqn, { ...el, ...patch });
  }
  const relations = [...ir.relations];
  for (const r of o.addedRelations) if (!relations.some((x) => x.id === r.id)) relations.push(r);
  return { ...ir, elements, children, relations };
}

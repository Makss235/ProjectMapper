// FR-B1.2 / FR-B1.3 / FR-B4 — scopes: keys, the project level, the scope that shows an element,
// parents for "level up", existence checks and "is the scope affected by an IRChange".
import type { DiagramModel, Scope } from '../../../shared/diagram-model';
import { ROOT_FQN, type FQN, type IRChange, type ProjectIR } from '../../../shared/ir';
import { hash16 } from '../../languages/python/hash';

export function scopeKey(scope: Scope): string {
  switch (scope.kind) {
    case 'package':
    case 'module':
    case 'class':
      return `${scope.kind}:${scope.fqn}`;
    case 'custom':
      return `custom:${scope.diagramId}`;
    case 'selection':
      return `selection:${hash16([...scope.fqns].sort().join('\n'))}`;
  }
}

export function sameScope(a: Scope, b: Scope): boolean {
  return scopeKey(a) === scopeKey(b);
}

const isPackage = (ir: Readonly<ProjectIR>, fqn: FQN): boolean => ir.elements.get(fqn)?.kind === 'package';

/**
 * The project level: `package:<root>` when there is exactly one root package and no root modules,
 * otherwise the virtual root `package:""` (FR-B1.2).
 */
export function projectScope(ir: Readonly<ProjectIR>): Scope {
  const roots = (ir.children.get(ROOT_FQN) ?? []).map((id) => ir.elements.get(id)).filter((e) => e !== undefined);
  if (roots.length === 1 && roots[0].kind === 'package') return { kind: 'package', fqn: roots[0].id };
  return { kind: 'package', fqn: ROOT_FQN };
}

/** Module or package (with `__init__.py`) that contains an element. */
export function moduleOf(ir: Readonly<ProjectIR>, fqn: FQN): FQN | undefined {
  let cur = ir.elements.get(fqn);
  while (cur && cur.kind !== 'module' && cur.kind !== 'package') cur = cur.parent !== undefined ? ir.elements.get(cur.parent) : undefined;
  return cur?.id;
}

/**
 * Scope where an element is visible (FR-B1.4 / FR-B3): class/interface → its class level;
 * method/field → class of the owner; function → its module; module/package → its own level.
 */
export function scopeOfElement(ir: Readonly<ProjectIR>, fqn: FQN): Scope | undefined {
  const el = ir.elements.get(fqn);
  if (!el) return undefined;
  switch (el.kind) {
    case 'class':
    case 'interface':
      return { kind: 'class', fqn };
    case 'method':
    case 'field': {
      const owner = el.parent !== undefined ? ir.elements.get(el.parent) : undefined;
      if (owner && (owner.kind === 'class' || owner.kind === 'interface')) return { kind: 'class', fqn: owner.id };
      const mod = moduleOf(ir, fqn);
      return mod !== undefined ? moduleScope(ir, mod) : undefined;
    }
    case 'function': {
      const mod = moduleOf(ir, fqn);
      return mod !== undefined ? moduleScope(ir, mod) : undefined;
    }
    case 'module':
      return { kind: 'module', fqn };
    case 'package':
      return { kind: 'package', fqn };
  }
}

/** Module-level scope of a module FQN; for a package (`__init__.py`) its package level. */
function moduleScope(ir: Readonly<ProjectIR>, fqn: FQN): Scope {
  return isPackage(ir, fqn) ? { kind: 'package', fqn } : { kind: 'module', fqn };
}

/** Parent scope for "level up" (FR-B1.3); undefined at the project level and for custom scopes. */
export function parentScope(ir: Readonly<ProjectIR>, scope: Scope): Scope | undefined {
  const project = projectScope(ir);
  switch (scope.kind) {
    case 'class': {
      const el = ir.elements.get(scope.fqn);
      const parent = el?.parent !== undefined ? ir.elements.get(el.parent) : undefined;
      if (!parent) return project;
      if (parent.kind === 'class' || parent.kind === 'interface') return { kind: 'class', fqn: parent.id };
      return moduleScope(ir, parent.id);
    }
    case 'module': {
      const parent = ir.elements.get(scope.fqn)?.parent;
      return parent !== undefined ? { kind: 'package', fqn: parent } : project;
    }
    case 'package': {
      if (sameScope(scope, project) || scope.fqn === ROOT_FQN) return undefined;
      const parent = ir.elements.get(scope.fqn)?.parent;
      return parent !== undefined ? { kind: 'package', fqn: parent } : { kind: 'package', fqn: ROOT_FQN };
    }
    default:
      return undefined;
  }
}

/** True if the scope's own element still exists (custom / selection always exist). */
export function scopeExists(ir: Readonly<ProjectIR>, scope: Scope): boolean {
  switch (scope.kind) {
    case 'package':
      return scope.fqn === ROOT_FQN || isPackage(ir, scope.fqn);
    case 'module':
      return ir.elements.get(scope.fqn)?.kind === 'module';
    case 'class': {
      const k = ir.elements.get(scope.fqn)?.kind;
      return k === 'class' || k === 'interface';
    }
    default:
      return true;
  }
}

/** FR-B4: nearest existing ancestor scope of a scope whose element was deleted. */
export function nearestExistingScope(ir: Readonly<ProjectIR>, scope: Scope): Scope {
  if (scopeExists(ir, scope)) return scope;
  if (scope.kind === 'package' || scope.kind === 'module' || scope.kind === 'class') {
    let fqn = scope.fqn;
    while (fqn.includes('.')) {
      fqn = fqn.slice(0, fqn.lastIndexOf('.'));
      const s = scopeOfElement(ir, fqn);
      if (s) return s.kind === 'class' || s.kind === 'module' || s.kind === 'package' ? s : projectScope(ir);
    }
  }
  return projectScope(ir);
}

/** FR-B4: does an IRChange touch what a model shows (scope element, nodes, members, ends of edges)? */
export function isModelAffected(model: DiagramModel, change: IRChange): boolean {
  const shown = new Set<string>();
  const scope = model.scope;
  if (scope.kind === 'package' || scope.kind === 'module' || scope.kind === 'class') shown.add(scope.fqn);
  if (scope.kind === 'selection' || scope.kind === 'custom') return true;
  for (const n of model.nodes) {
    if (n.fqn !== undefined) shown.add(n.fqn);
    for (const m of n.members ?? []) shown.add(m.id);
    for (const c of n.chips ?? []) shown.add(c.id);
  }
  const parentOf = (fqn: FQN): FQN => fqn.slice(0, Math.max(0, fqn.lastIndexOf('.')));
  for (const fqn of [...change.added, ...change.removed, ...change.changed]) {
    if (shown.has(fqn) || shown.has(parentOf(fqn))) return true;
    if (scope.kind === 'package' && scope.fqn === ROOT_FQN && !fqn.includes('.')) return true;
  }
  return false;
}

/** Parses a scope key back into a scope (`selection:` cannot be restored). */
export function scopeFromKey(key: string | undefined): Scope | undefined {
  if (!key) return undefined;
  const i = key.indexOf(':');
  if (i < 0) return undefined;
  const kind = key.slice(0, i);
  const rest = key.slice(i + 1);
  if (kind === 'package' || kind === 'module' || kind === 'class') return { kind, fqn: rest };
  if (kind === 'custom') return { kind, diagramId: rest };
  return undefined;
}

/**
 * The requested scope if it fits, otherwise the scope where `focus` (or the requested element)
 * is visible: a chip may point to a subpackage, a search hit to a method, etc.
 */
export function normalizeScope(ir: Readonly<ProjectIR>, scope: Scope, focus?: FQN): Scope {
  if (scope.kind === 'custom' || scope.kind === 'selection') return scope;
  if (scopeExists(ir, scope)) return scope;
  if (focus !== undefined) {
    const s = scopeOfElement(ir, focus);
    if (s) return s;
  }
  return scopeOfElement(ir, scope.fqn) ?? nearestExistingScope(ir, scope);
}

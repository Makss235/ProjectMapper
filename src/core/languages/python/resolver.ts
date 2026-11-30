// FR-A1.4 — name tables, relative imports, re-exports, `*`, relations.
import type { FQN, IRElement, IRRelation, RelationKind } from '../../../shared/ir';
import type { FileIR, ImportBinding, ResolveResult } from '../adapter';
import { parentFqn } from './modules';

const MAX_REEXPORT_STEPS = 5;
const IMPLICIT_BASES = new Set(['object', 'ABC', 'abc.ABC', 'Protocol', 'typing.Protocol', 'typing_extensions.Protocol', 'Generic', 'typing.Generic']);
const CLASS_KINDS = new Set(['class', 'interface']);

type Candidate =
  | { type: 'element'; fqn: FQN }
  | { type: 'module'; fqn: FQN }
  | { type: 'from'; module: FQN; name: string }
  | { type: 'star'; module: FQN }
  | { type: 'opaque' };

interface ModuleTable {
  fqn: FQN;
  isPackage: boolean;
  names: Map<string, Candidate[]>;
  stars: FQN[];
  all?: string[];
  bindings: ImportBinding[];
}

/** Absolute module of a relative import (`level` dots) in module `moduleFqn`. */
export function absoluteModule(moduleFqn: FQN, isPackage: boolean, level: number, module: string): FQN | undefined {
  if (level === 0) return module;
  let base: FQN | undefined = isPackage ? moduleFqn : parentFqn(moduleFqn) ?? '';
  for (let i = 1; i < level; i++) {
    if (base === undefined || base === '') return undefined;
    base = parentFqn(base) ?? '';
  }
  if (base === undefined) return undefined;
  if (base === '') return module === '' ? undefined : module;
  return module === '' ? base : `${base}.${module}`;
}

export class Resolver {
  private readonly tables = new Map<FQN, ModuleTable>();
  private readonly elements = new Map<FQN, IRElement>();
  /** Module/package FQNs of the project, incl. namespace packages (prefixes of module FQNs). */
  private readonly modules = new Set<FQN>();

  constructor(files: ReadonlyMap<string, FileIR>) {
    const sorted = [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    for (const f of sorted) {
      for (const el of f.elements) if (!this.elements.has(el.id)) this.elements.set(el.id, el);
      let m: FQN | undefined = f.moduleFqn;
      while (m !== undefined) {
        this.modules.add(m);
        m = parentFqn(m);
      }
    }
    for (const f of sorted) {
      if (this.tables.has(f.moduleFqn)) continue;
      const moduleEl = f.elements.find((e) => e.id === f.moduleFqn);
      this.tables.set(f.moduleFqn, this.buildTable(f, moduleEl?.kind === 'package'));
    }
  }

  private buildTable(f: FileIR, isPackage: boolean): ModuleTable {
    const table: ModuleTable = { fqn: f.moduleFqn, isPackage, names: new Map(), stars: [], bindings: f.imports };
    type Entry = { pos: number; col: number; name: string; c: Candidate };
    const entries: Entry[] = [];
    for (const el of f.elements) {
      if (el.parent === f.moduleFqn && el.kind !== 'module' && el.kind !== 'package') {
        entries.push({ pos: el.location.range.startLine, col: el.location.range.startCol, name: el.name, c: { type: 'element', fqn: el.id } });
      }
    }
    for (const b of f.imports) {
      const pos = b.range.startLine;
      const col = b.range.startCol;
      switch (b.kind) {
        case 'import':
          if (b.bindsTopLevel) entries.push({ pos, col, name: b.local, c: { type: 'module', fqn: b.module.split('.')[0] } });
          else entries.push({ pos, col, name: b.local, c: { type: 'module', fqn: b.module } });
          break;
        case 'from': {
          const mod = absoluteModule(f.moduleFqn, isPackage, b.level, b.module);
          entries.push({ pos, col, name: b.local, c: mod === undefined ? { type: 'opaque' } : { type: 'from', module: mod, name: b.name } });
          break;
        }
        case 'star': {
          const mod = absoluteModule(f.moduleFqn, isPackage, b.level, b.module);
          if (mod !== undefined) table.stars.push(mod);
          break;
        }
        case 'assign':
          entries.push({ pos, col, name: b.local, c: { type: 'opaque' } });
          break;
        case 'all':
          table.all = b.names;
          break;
      }
    }
    entries.sort((a, b) => a.pos - b.pos || a.col - b.col);
    for (const e of entries) {
      const list = table.names.get(e.name);
      if (list) list.push(e.c);
      else table.names.set(e.name, [e.c]);
    }
    return table;
  }

  isModule(fqn: FQN): boolean {
    return this.modules.has(fqn);
  }

  element(fqn: FQN): IRElement | undefined {
    return this.elements.get(fqn);
  }

  /** Names exported by `import *` from a module: `__all__`, else public names (incl. names the
   *  module itself got through `import *`). */
  private starNames(mod: FQN, visiting = new Set<FQN>()): string[] {
    const t = this.tables.get(mod);
    if (!t || visiting.has(mod)) return [];
    if (t.all) return t.all;
    visiting.add(mod);
    const names = new Set(t.names.keys());
    for (const star of t.stars) for (const n of this.starNames(star, visiting)) names.add(n);
    return [...names].filter((n) => !n.startsWith('_'));
  }

  /** Resolves a dotted name used in module `mod` to a project FQN (element or module), or undefined. */
  resolveName(mod: FQN, dotted: string): FQN | undefined {
    const parts = dotted.split('.');
    let target = this.lookup(mod, parts[0], 0, new Set());
    for (let i = 1; i < parts.length && target !== undefined; i++) target = this.member(target, parts[i], 0, new Set());
    return target;
  }

  /** Name `name` in the namespace of module `mod`. */
  private lookup(mod: FQN, name: string, depth: number, visiting: Set<string>): FQN | undefined {
    if (depth > MAX_REEXPORT_STEPS) return undefined;
    const key = `${mod}|${name}`;
    if (visiting.has(key)) return undefined;
    visiting.add(key);
    try {
      const t = this.tables.get(mod);
      if (!t) return undefined;
      const cands = t.names.get(name) ?? [];
      // Last binding wins in Python; for conditional bindings (try/except ImportError,
      // if TYPE_CHECKING) prefer the latest one that resolves inside the project.
      for (let i = cands.length - 1; i >= 0; i--) {
        const r = this.candidate(cands[i], depth, visiting);
        if (r !== undefined) return r;
      }
      for (const star of t.stars) {
        if (this.starNames(star).includes(name)) {
          const r = this.inModule(star, name, depth + 1, visiting);
          if (r !== undefined) return r;
        }
      }
      return undefined;
    } finally {
      visiting.delete(key);
    }
  }

  private candidate(c: Candidate, depth: number, visiting: Set<string>): FQN | undefined {
    switch (c.type) {
      case 'element':
        return c.fqn;
      case 'module':
        return this.modules.has(c.fqn) ? c.fqn : undefined;
      case 'from': {
        const r = this.inModule(c.module, c.name, depth + 1, visiting);
        if (r !== undefined) return r;
        return undefined;
      }
      default:
        return undefined;
    }
  }

  /** Attribute `name` of module/package `mod`: namespace first, then a submodule. */
  private inModule(mod: FQN, name: string, depth: number, visiting: Set<string>): FQN | undefined {
    if (!this.modules.has(mod)) return undefined;
    const r = this.lookup(mod, name, depth, visiting);
    if (r !== undefined) return r;
    const sub = mod === '' ? name : `${mod}.${name}`;
    return this.modules.has(sub) ? sub : undefined;
  }

  private member(target: FQN, part: string, depth: number, visiting: Set<string>): FQN | undefined {
    if (this.modules.has(target)) return this.inModule(target, part, depth, visiting);
    const el = this.elements.get(target);
    if (el && CLASS_KINDS.has(el.kind)) {
      const child = this.elements.get(`${target}.${part}`);
      return child?.parent === target ? child.id : undefined;
    }
    return undefined;
  }

  /** Module that contains a resolved FQN (a module/package itself, or the owner of an element). */
  moduleOf(fqn: FQN): FQN | undefined {
    if (this.modules.has(fqn)) return fqn;
    let p = this.elements.get(fqn)?.parent;
    while (p !== undefined && !this.modules.has(p)) p = this.elements.get(p)?.parent;
    return p;
  }

  tableOf(mod: FQN): ModuleTable | undefined {
    return this.tables.get(mod);
  }

  /** Import targets of a module with the number of imported names per target module. */
  importTargets(mod: FQN): Map<FQN, number> {
    const t = this.tables.get(mod);
    const out = new Map<FQN, number>();
    if (!t) return out;
    const add = (target: FQN | undefined): void => {
      if (target === undefined) return;
      const m = this.moduleOf(target);
      if (m === undefined || m === mod) return;
      out.set(m, (out.get(m) ?? 0) + 1);
    };
    for (const b of t.bindings) {
      switch (b.kind) {
        case 'import':
          add(this.modules.has(b.module) ? b.module : undefined);
          break;
        case 'from': {
          const abs = absoluteModule(mod, t.isPackage, b.level, b.module);
          if (abs !== undefined) add(this.inModule(abs, b.name, 0, new Set()));
          break;
        }
        case 'star': {
          const abs = absoluteModule(mod, t.isPackage, b.level, b.module);
          if (abs === undefined || !this.modules.has(abs)) break;
          const names = this.starNames(abs);
          let any = false;
          for (const n of names) {
            const r = this.inModule(abs, n, 0, new Set());
            if (r !== undefined) {
              add(r);
              any = true;
            }
          }
          if (!any && abs !== mod) out.set(abs, Math.max(out.get(abs) ?? 0, 1));
          break;
        }
        default:
          break;
      }
    }
    return out;
  }
}

function relationId(kind: RelationKind, from: FQN, to: FQN, via?: string): string {
  return `${kind}:${from}->${to}${via !== undefined ? `#${via}` : ''}`;
}

/** Full resolution: relations (sorted by id) and external bases of classes. */
export function resolveProject(files: ReadonlyMap<string, FileIR>): ResolveResult {
  const r = new Resolver(files);
  const relations = new Map<string, IRRelation>();
  const externalBases = new Map<FQN, string[]>();
  const add = (rel: IRRelation): void => {
    if (!relations.has(rel.id)) relations.set(rel.id, rel);
  };
  const isClass = (fqn: FQN | undefined): fqn is FQN => fqn !== undefined && CLASS_KINDS.has(r.element(fqn)?.kind ?? '');
  const sorted = [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  // inheritance / realization
  for (const f of sorted) {
    for (const [cls, bases] of f.rawBases) {
      if (r.element(cls)?.location.file !== f.path) continue;
      for (const b of bases) {
        if (IMPLICIT_BASES.has(b.name)) continue;
        const target = r.resolveName(f.moduleFqn, b.name);
        if (isClass(target) && target !== cls) {
          const kind: RelationKind = r.element(target)?.kind === 'interface' ? 'realization' : 'inheritance';
          add({ id: relationId(kind, cls, target), kind, from: cls, to: target });
        } else if (target === undefined || !isClass(target)) {
          const list = externalBases.get(cls) ?? [];
          list.push(b.text);
          externalBases.set(cls, list);
        }
      }
    }
  }
  const structural = new Set<string>();
  const pairKey = (a: FQN, b: FQN): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (const rel of relations.values()) structural.add(pairKey(rel.from, rel.to));

  // association
  for (const f of sorted) {
    for (const [owner, refs] of f.rawTypeRefs) {
      const el = r.element(owner);
      if (!el || el.location.file !== f.path || el.kind !== 'field' || el.parent === undefined || !isClass(el.parent)) continue;
      for (const ref of refs) {
        if (ref.role !== 'field') continue;
        const target = r.resolveName(f.moduleFqn, ref.name);
        if (!isClass(target)) continue;
        add({ id: relationId('association', el.parent, target, el.name), kind: 'association', from: el.parent, to: target, multiplicity: ref.multiplicity, via: el.name });
        structural.add(pairKey(el.parent, target));
      }
    }
  }
  // dependency
  for (const f of sorted) {
    for (const [owner, refs] of f.rawTypeRefs) {
      const el = r.element(owner);
      if (!el || el.location.file !== f.path || el.kind !== 'method' || el.parent === undefined || !isClass(el.parent)) continue;
      for (const ref of refs) {
        if (ref.role === 'field') continue;
        const target = r.resolveName(f.moduleFqn, ref.name);
        if (!isClass(target) || target === el.parent || structural.has(pairKey(el.parent, target))) continue;
        add({ id: relationId('dependency', el.parent, target), kind: 'dependency', from: el.parent, to: target });
      }
    }
  }
  // import
  for (const f of sorted) {
    for (const [target, count] of r.importTargets(f.moduleFqn)) {
      add({ id: relationId('import', f.moduleFqn, target), kind: 'import', from: f.moduleFqn, to: target, count });
    }
  }
  const list = [...relations.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { relations: list, externalBases };
}

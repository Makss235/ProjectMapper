import type { FQN, IRElement, IRRelation } from '../../../shared/ir';
import type { FileIR, ParseContext, ResolveResult } from '../adapter';

interface Symbol { file: FileIR; element: IRElement }
interface Alias { file: FileIR; target: string }

function includePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function insert<T>(map: Map<string, T[]>, key: string, value: T): void {
  const entries = map.get(key);
  if (entries) entries.push(value);
  else map.set(key, [value]);
}

function scopes(owner: string, name: string): string[] {
  if (name.startsWith('::')) return [name.slice(2)];
  const parts = owner.split('::').filter(Boolean);
  const choices: string[] = [];
  for (let i = parts.length; i >= 0; i--) choices.push([...parts.slice(0, i), name].join('::'));
  return choices;
}

export function resolveNative(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): ResolveResult {
  const symbols = new Map<string, Symbol[]>();
  const aliases = new Map<string, Alias[]>();
  const suffixes = new Map<string, FileIR[]>();
  const includes = new Map<string, FileIR[]>();
  const definitions = new Map<string, Array<{ file: FileIR; hash: string }>>();
  const externalBases = new Map<FQN, string[]>();
  const implementations = new Map<FQN, string>();
  const relations = new Map<string, IRRelation>();

  for (const file of files.values()) {
    if (!file.native) continue;
    for (const el of file.elements) {
      if (el.kind === 'class' || el.kind === 'interface') insert(symbols, file.native.scopes[el.id], { file, element: el });
    }
    for (const [name, target] of Object.entries(file.native.aliases)) {
      if (target !== name) insert(aliases, name, { file, target });
    }
    for (const { name, signature, bodyHash } of file.native.definitions) insert(definitions, `${name}#${signature}`, { file, hash: bodyHash });
    const parts = file.path.split('/');
    for (let i = 0; i < parts.length; i++) insert(suffixes, parts.slice(i).join('/'), file);
  }
  for (const file of files.values()) {
    const resolved = new Set<FileIR>();
    for (const item of file.native?.includes ?? []) {
      const name = item.path.replace(/\\/g, '/');
      if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) continue;
      const directory = file.path.slice(0, file.path.lastIndexOf('/') + 1);
      const relative = item.quoted ? files.get(includePath(directory + name)) : undefined;
      const roots = [...ctx.sourceRoots, '.'].map((root) => files.get(includePath(`${root}/${name}`)));
      const tail = suffixes.get(includePath(name));
      const target = relative ?? roots.find((f) => f?.native) ?? (tail?.length === 1 ? tail[0] : undefined);
      if (target?.native && target !== file) resolved.add(target);
    }
    includes.set(file.path, [...resolved]);
    for (const target of resolved) {
      const id = `import:${file.moduleFqn}->${target.moduleFqn}`;
      relations.set(id, { id, kind: 'import', from: file.moduleFqn, to: target.moduleFqn, count: 1 });
    }
  }

  const visibility = new Map<string, Set<FileIR>>();
  const reachable = (file: FileIR): Set<FileIR> => {
    const cached = visibility.get(file.path);
    if (cached) return cached;
    const seen = new Set([file]);
    for (const next of seen) for (const included of includes.get(next.path) ?? []) seen.add(included);
    visibility.set(file.path, seen);
    return seen;
  };
  const pick = <T extends { file: FileIR }>(options: readonly T[], file: FileIR): T | undefined => {
    const local = options.find((option) => option.file === file);
    if (local) return local;
    const inScope = options.filter((option) => reachable(file).has(option.file));
    if (inScope.length > 0) return inScope.length === 1 ? inScope[0] : undefined;
    return options.length === 1 ? options[0] : undefined;
  };
  const findType = (file: FileIR, owner: string, name: string, visited = new Set<string>()): IRElement | undefined => {
    for (const qualified of scopes(owner, name)) {
      const direct = pick(symbols.get(qualified) ?? [], file);
      if (direct) return direct.element;
      const alias = pick(aliases.get(qualified) ?? [], file);
      if (alias && !visited.has(qualified)) {
        visited.add(qualified);
        const scope = qualified.split('::').slice(0, -1).join('::');
        const match = findType(alias.file, scope, alias.target, visited);
        if (match) return match;
      }
    }
    return undefined;
  };

  for (const file of files.values()) {
    if (!file.native) continue;
    const local = new Map(file.elements.map((e) => [e.id, e]));
    for (const el of file.elements) {
      const name = file.native.scopes[el.id];
      if (!name) continue;
      const owner = name.split('::').slice(0, -1).join('::');
      for (const base of file.rawBases.get(el.id) ?? []) {
        const target = findType(file, owner, base.name);
        if (!target) { insert(externalBases, el.id, base.text); continue; }
        if (el.id === target.id) continue;
        const id = `inheritance:${el.id}->${target.id}`;
        relations.set(id, { id, kind: 'inheritance', from: el.id, to: target.id });
      }
      const parent = el.parent ? local.get(el.parent) : undefined;
      if (parent?.kind === 'class' || parent?.kind === 'interface') {
        for (const ref of file.rawTypeRefs.get(el.id) ?? []) {
          const target = findType(file, owner, ref.name);
          if (!target || parent.id === target.id) continue;
          const kind = ref.role === 'field' ? 'association' : 'dependency';
          const id = `${kind}:${parent.id}->${target.id}${kind === 'association' ? `#${el.name}` : ''}`;
          const relation: IRRelation = { id, kind, from: parent.id, to: target.id };
          if (kind === 'association') { relation.via = el.name; relation.multiplicity = ref.multiplicity; }
          relations.set(id, relation);
        }
      }
      if (el.status === 'stub' && (el.kind === 'method' || el.kind === 'function') && !el.modifiers.static) {
        const key = name + el.id.slice(el.id.lastIndexOf('#'));
        const candidates = (definitions.get(key) ?? []).filter((d) => reachable(d.file).has(file));
        if (candidates.length === 1) implementations.set(el.id, candidates[0].hash);
      }
    }
  }
  return { relations: [...relations.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), externalBases, implementations };
}

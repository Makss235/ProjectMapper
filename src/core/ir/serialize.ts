// JSON (de)serialization of FileIR (IR cache, §5.6.2) and of ProjectIR (`showIR`, snapshots).
import type { FQN, IRElement, ProjectIR } from '../../shared/ir';
import type { FileIR, ImportBinding, RawRef, RawTypeRef } from '../languages/adapter';

export interface SerializedFileIR {
  path: string;
  moduleFqn: FQN;
  elements: IRElement[];
  imports: ImportBinding[];
  rawBases: Array<[FQN, RawRef[]]>;
  rawTypeRefs: Array<[FQN, RawTypeRef[]]>;
  parseOk: boolean;
  diagnostics: FileIR['diagnostics'];
  native?: FileIR['native'];
}

export function serializeFileIR(f: FileIR): SerializedFileIR {
  return {
    path: f.path,
    moduleFqn: f.moduleFqn,
    elements: f.elements,
    imports: f.imports,
    rawBases: [...f.rawBases],
    rawTypeRefs: [...f.rawTypeRefs],
    parseOk: f.parseOk,
    diagnostics: f.diagnostics,
    ...(f.native ? { native: f.native } : {}),
  };
}

export function deserializeFileIR(s: SerializedFileIR): FileIR {
  if (!s || typeof s.path !== 'string' || typeof s.moduleFqn !== 'string' || !Array.isArray(s.elements)) {
    throw new Error('Invalid serialized FileIR');
  }
  return {
    path: s.path,
    moduleFqn: s.moduleFqn,
    elements: s.elements,
    imports: Array.isArray(s.imports) ? s.imports : [],
    rawBases: new Map(Array.isArray(s.rawBases) ? s.rawBases : []),
    rawTypeRefs: new Map(Array.isArray(s.rawTypeRefs) ? s.rawTypeRefs : []),
    parseOk: s.parseOk !== false,
    diagnostics: Array.isArray(s.diagnostics) ? s.diagnostics : [],
    ...(s.native ? { native: s.native } : {}),
  };
}

/** Plain-JSON view of a ProjectIR: Maps become objects/arrays, elements in children order. */
export interface ProjectIRJson {
  version: number;
  language: ProjectIR['language'];
  sourceRoots: string[];
  elements: IRElement[];
  children: Record<FQN, FQN[]>;
  relations: ProjectIR['relations'];
  diagnostics: ProjectIR['diagnostics'];
}

export function projectIRToJson(ir: Readonly<ProjectIR>): ProjectIRJson {
  const ordered: IRElement[] = [];
  const seen = new Set<FQN>();
  const visit = (fqn: FQN): void => {
    for (const id of ir.children.get(fqn) ?? []) {
      const el = ir.elements.get(id);
      if (!el || seen.has(id)) continue;
      seen.add(id);
      ordered.push(el);
      visit(id);
    }
  };
  visit('');
  for (const [id, el] of ir.elements) if (!seen.has(id)) ordered.push(el);
  const children: Record<FQN, FQN[]> = {};
  for (const key of [...ir.children.keys()].sort()) children[key] = ir.children.get(key) ?? [];
  return {
    version: ir.version,
    language: ir.language,
    sourceRoots: [...ir.sourceRoots],
    elements: ordered,
    children,
    relations: ir.relations,
    diagnostics: ir.diagnostics,
  };
}

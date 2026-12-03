// §5.4 — Project index: holds the current ProjectIR, applies file updates, notifies listeners.
import { ROOT_FQN, type Diagnostic, type FQN, type IRChange, type IRElement, type IRRelation, type ProjectIR } from '../../shared/ir';
import { englishLocalizer, type Localizer } from '../l10n';
import { hasResolveWithDetails, type FileIR, type LanguageAdapter, type ParseContext } from '../languages/adapter';
import { aggregateModule } from './aggregate';
import { deserializeFileIR, serializeFileIR, type SerializedFileIR } from './serialize';

export interface ProjectIndex {
  readonly ir: Readonly<ProjectIR>;
  setFiles(files: Map<string, FileIR>): void;      // полная загрузка
  updateFiles(changed: FileIR[], removed: string[]): IRChange; // инкрементально
  get(fqn: FQN): IRElement | undefined;
  childrenOf(fqn: FQN): IRElement[];
  elementAt(file: string, line: number, col: number): IRElement | undefined; // самый глубокий
  relationsOf(fqn: FQN): IRRelation[];
  onDidChange(listener: (c: IRChange) => void): () => void;
  serialize(): string;  deserialize(json: string): void;   // кэш
}

// ── Implementation ──────────────────────────────────────────────────────────

/**
 * State of one file in the index. When a file stops parsing (FR-A1.8, `parseOk = false`) the
 * previous successful FileIR is kept in `fileIR` and the errors go to `syntaxErrors`.
 */
export interface IndexedFile {
  fileIR: FileIR;
  syntaxErrors?: Diagnostic[];
}

export interface SerializedIndexedFile {
  fileIR: SerializedFileIR;
  syntaxErrors?: Diagnostic[];
}

interface SerializedIndex {
  format: number;
  files: Record<string, SerializedIndexedFile>;
}

const INDEX_FORMAT = 1;
const ZERO = { startLine: 0, startCol: 0, endLine: 0, endCol: 0 };

type Resolver = Pick<LanguageAdapter, 'resolve'>;

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function dirname(p: string): string {
  const i = p.lastIndexOf('/');
  return i < 0 ? '.' : p.slice(0, i);
}

function cloneElement(el: IRElement): IRElement {
  return { ...el, modifiers: { ...el.modifiers }, decorators: [...el.decorators], location: { ...el.location } };
}

function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

function contains(r: IRElement['location']['range'], line: number, col: number): boolean {
  if (line < r.startLine || line > r.endLine) return false;
  if (line === r.startLine && col < r.startCol) return false;
  if (line === r.endLine && col > r.endCol) return false;
  return true;
}

function rangeSize(r: IRElement['location']['range']): number {
  return (r.endLine - r.startLine) * 100000 + (r.endCol - r.startCol);
}

export class ProjectIndexImpl implements ProjectIndex {
  private files = new Map<string, IndexedFile>();
  private state: ProjectIR;
  private byFile = new Map<string, IRElement[]>();
  private byFqnRelations = new Map<FQN, IRRelation[]>();
  /** Element → the FileIR element it was cloned from (unchanged files keep the same objects). */
  private sources = new Map<FQN, IRElement>();
  private readonly listeners = new Set<(c: IRChange) => void>();

  constructor(
    private readonly adapter: Resolver,
    private ctx: ParseContext,
    private readonly l10n: Localizer = englishLocalizer,
  ) {
    this.state = this.emptyIR(0);
  }

  get ir(): Readonly<ProjectIR> {
    return this.state;
  }

  get parseContext(): ParseContext {
    return this.ctx;
  }

  /** Changes source roots (the caller re-parses all files and calls `setFiles`). */
  setParseContext(ctx: ParseContext): void {
    this.ctx = ctx;
  }

  /** Indexed files (effective FileIR + syntax errors), for the IR cache. */
  entries(): ReadonlyMap<string, IndexedFile> {
    return this.files;
  }

  setFiles(files: Map<string, FileIR>): void {
    const next = new Map<string, IndexedFile>();
    for (const [path, f] of files) next.set(path, f.parseOk ? { fileIR: f } : { fileIR: f, syntaxErrors: this.errorsOf(f) });
    this.files = next;
    this.commit();
  }

  /** Restores indexed files (e.g. from the cache) without re-parsing. */
  restore(entries: ReadonlyMap<string, IndexedFile>): IRChange {
    this.files = new Map(entries);
    return this.commit();
  }

  updateFiles(changed: FileIR[], removed: string[]): IRChange {
    for (const path of removed) this.files.delete(path);
    for (const f of changed) {
      if (f.parseOk) {
        this.files.set(f.path, { fileIR: f });
        continue;
      }
      const prev = this.files.get(f.path);
      // FR-A1.8: keep the previous successful version; without one use the partial result.
      this.files.set(f.path, prev ? { fileIR: prev.fileIR, syntaxErrors: this.errorsOf(f) } : { fileIR: f, syntaxErrors: this.errorsOf(f) });
    }
    return this.commit();
  }

  private errorsOf(f: FileIR): Diagnostic[] {
    const errors = f.diagnostics.filter((d) => d.severity === 'error');
    return errors.length > 0 ? errors : [{ file: f.path, severity: 'error', message: this.l10n.t('Syntax error') }];
  }

  get(fqn: FQN): IRElement | undefined {
    return this.state.elements.get(fqn);
  }

  childrenOf(fqn: FQN): IRElement[] {
    const ids = this.state.children.get(fqn) ?? [];
    return ids.map((id) => this.state.elements.get(id)).filter((e): e is IRElement => e !== undefined);
  }

  elementAt(file: string, line: number, col: number): IRElement | undefined {
    let best: IRElement | undefined;
    for (const el of this.byFile.get(file) ?? []) {
      if (!contains(el.location.range, line, col)) continue;
      if (!best || rangeSize(el.location.range) < rangeSize(best.location.range)) best = el;
    }
    return best;
  }

  relationsOf(fqn: FQN): IRRelation[] {
    return this.byFqnRelations.get(fqn) ?? [];
  }

  onDidChange(listener: (c: IRChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  serialize(): string {
    const files: Record<string, SerializedIndexedFile> = {};
    for (const path of [...this.files.keys()].sort(compareStrings)) files[path] = serializeIndexedFile(this.files.get(path) as IndexedFile);
    const data: SerializedIndex = { format: INDEX_FORMAT, files };
    return JSON.stringify(data);
  }

  deserialize(json: string): void {
    const data = JSON.parse(json) as Partial<SerializedIndex>;
    if (data.format !== INDEX_FORMAT || !data.files || typeof data.files !== 'object') throw new Error('Unsupported IR index format');
    const entries = new Map<string, IndexedFile>();
    for (const [path, e] of Object.entries(data.files)) entries.set(path, deserializeIndexedFile(e));
    this.restore(entries);
  }

  // ── rebuild ──────────────────────────────────────────────────────────────

  private emptyIR(version: number): ProjectIR {
    return { version, language: 'python', sourceRoots: [...this.ctx.sourceRoots], elements: new Map(), children: new Map(), relations: [], diagnostics: [] };
  }

  private commit(): IRChange {
    const prev = this.state;
    const prevSources = this.sources;
    const next = this.build(prev.version + 1);
    const change = diff(prev, next, prevSources, this.sources);
    this.state = next;
    for (const l of [...this.listeners]) {
      try {
        l(change);
      } catch {
        // A failing listener must not break the index (NFR-09); listeners report their own errors.
      }
    }
    return change;
  }

  private build(version: number): ProjectIR {
    const ir = this.emptyIR(version);
    const { elements, diagnostics } = ir;
    const paths = [...this.files.keys()].sort(compareStrings);
    const effective = new Map<string, FileIR>();
    this.byFile = new Map();
    this.sources = new Map();

    for (const path of paths) {
      const entry = this.files.get(path) as IndexedFile;
      const f = entry.fileIR;
      effective.set(path, f);
      const own: IRElement[] = [];
      for (const src of f.elements) {
        if (elements.has(src.id)) {
          diagnostics.push({ file: path, severity: 'warning', message: this.l10n.t('"{0}" is already defined in {1}; this definition is ignored', src.id, elements.get(src.id)?.location.file ?? ''), range: src.location.nameRange });
          continue;
        }
        const el = cloneElement(src);
        this.sources.set(el.id, src);
        if (el.id === f.moduleFqn && entry.syntaxErrors) el.hasSyntaxError = true;
        elements.set(el.id, el);
        own.push(el);
      }
      this.byFile.set(path, own);
      diagnostics.push(...(entry.syntaxErrors ?? []), ...f.diagnostics.filter((d) => !entry.syntaxErrors || d.severity !== 'error'));
    }

    // Namespace packages (FR-A1.1): ancestors of modules without `__init__.py`.
    const roots = [...elements.values()].filter((e) => e.kind === 'module' || e.kind === 'package');
    for (const el of roots) {
      let child = el;
      let folder = el.kind === 'package' && el.location.file.endsWith('__init__.py') ? dirname(dirname(el.location.file)) : dirname(el.location.file);
      while (child.parent !== undefined && !elements.has(child.parent)) {
        const fqn = child.parent;
        const dot = fqn.lastIndexOf('.');
        const pkg: IRElement = {
          id: fqn, kind: 'package', name: fqn.slice(dot + 1),
          location: { file: folder, range: ZERO, nameRange: ZERO },
          visibility: 'public', modifiers: {}, decorators: [], status: 'none',
        };
        if (dot >= 0) pkg.parent = fqn.slice(0, dot);
        elements.set(fqn, pkg);
        child = pkg;
        folder = dirname(folder);
      }
    }

    const languages = new Set([...effective.values()].map((f) => f.native?.language ?? 'python'));
    ir.language = languages.size > 1 ? 'mixed' : [...languages][0] ?? 'python';

    // Relations and external bases.
    if (hasResolveWithDetails(this.adapter)) {
      const res = this.adapter.resolveWithDetails(effective, this.ctx);
      ir.relations = res.relations;
      for (const [cls, bases] of res.externalBases) {
        const el = elements.get(cls);
        if (el && bases.length > 0) el.externalBases = [...bases];
      }
      for (const [id, bodyHash] of res.implementations ?? []) {
        const member = elements.get(id);
        if (member?.status === 'stub') {
          member.status = 'implemented';
          member.bodyHash = bodyHash;
        }
      }
    } else {
      ir.relations = this.adapter.resolve(effective, this.ctx);
    }

    // Children index, ordered by position in file (other files: by name).
    const children = new Map<FQN, IRElement[]>();
    for (const el of elements.values()) {
      const p = el.parent ?? ROOT_FQN;
      const list = children.get(p);
      if (list) list.push(el);
      else children.set(p, [el]);
    }
    for (const [p, list] of children) {
      const parentFile = elements.get(p)?.location.file;
      list.sort((a, b) => {
        const sa = a.location.file === parentFile ? 0 : 1;
        const sb = b.location.file === parentFile ? 0 : 1;
        if (sa !== sb) return sa - sb;
        if (sa === 0) return a.location.range.startLine - b.location.range.startLine || a.location.range.startCol - b.location.range.startCol;
        return compareStrings(a.name, b.name);
      });
      ir.children.set(p, list.map((e) => e.id));
    }

    // FR-B5.2 aggregates: modules, then packages bottom-up.
    for (const el of elements.values()) {
      if (el.kind === 'module' || (el.kind === 'package' && el.location.file.endsWith('.py'))) aggregateModule(el, children);
    }
    const packageTotals = (pkg: IRElement): [number, number] => {
      let impl = pkg.progress?.implemented ?? 0;
      let total = pkg.progress?.total ?? 0;
      for (const k of children.get(pkg.id) ?? []) {
        if (k.kind === 'module') {
          impl += k.progress?.implemented ?? 0;
          total += k.progress?.total ?? 0;
        } else if (k.kind === 'package') {
          const [i, t] = packageTotals(k);
          impl += i;
          total += t;
        }
      }
      pkg.progress = { implemented: impl, total };
      pkg.status = total === 0 ? 'none' : impl === total ? 'implemented' : impl === 0 ? 'stub' : 'partial';
      return [impl, total];
    };
    for (const el of elements.values()) if (el.kind === 'package' && el.parent === undefined) packageTotals(el);

    // Relation index.
    this.byFqnRelations = new Map();
    for (const r of ir.relations) {
      for (const fqn of r.from === r.to ? [r.from] : [r.from, r.to]) {
        const list = this.byFqnRelations.get(fqn);
        if (list) list.push(r);
        else this.byFqnRelations.set(fqn, [r]);
      }
    }
    diagnostics.sort((a, b) => compareStrings(a.file, b.file) || (a.range?.startLine ?? 0) - (b.range?.startLine ?? 0));
    return ir;
  }
}

/** Compares the fields of an element that depend on other files (resolution, aggregates, syntax). */
function sameDerived(a: IRElement, b: IRElement): boolean {
  if (a.status !== b.status || a.bodyHash !== b.bodyHash || a.hasSyntaxError !== b.hasSyntaxError || a.parent !== b.parent || a.location.file !== b.location.file) return false;
  if ((a.progress?.implemented ?? -1) !== (b.progress?.implemented ?? -1) || (a.progress?.total ?? -1) !== (b.progress?.total ?? -1)) return false;
  const ea = a.externalBases;
  const eb = b.externalBases;
  if (ea === eb) return true;
  if (!ea || !eb || ea.length !== eb.length) return false;
  return ea.every((x, i) => x === eb[i]);
}

function relationKey(r: IRRelation): string {
  return `${r.id}|${r.multiplicity ?? ''}|${r.count ?? ''}|${r.via ?? ''}`;
}

function diff(prev: ProjectIR, next: ProjectIR, prevSources: ReadonlyMap<FQN, IRElement>, nextSources: ReadonlyMap<FQN, IRElement>): IRChange {
  const added: FQN[] = [];
  const removed: FQN[] = [];
  const changed = new Set<FQN>();
  for (const [id, el] of next.elements) {
    const old = prev.elements.get(id);
    if (!old) added.push(id);
    else if (prevSources.get(id) === nextSources.get(id) && nextSources.has(id)) {
      // Same parse result: only cross-file fields can differ.
      if (!sameDerived(old, el)) changed.add(id);
    } else if (stableStringify(old) !== stableStringify(el)) changed.add(id);
  }
  for (const id of prev.elements.keys()) if (!next.elements.has(id)) removed.push(id);
  // Elements whose relations changed are reported as changed too (diagrams depend on them).
  const prevRel = new Map(prev.relations.map((r) => [r.id, relationKey(r)]));
  const nextRel = new Map(next.relations.map((r) => [r.id, relationKey(r)]));
  const touch = (r: IRRelation): void => {
    for (const fqn of [r.from, r.to]) if (next.elements.has(fqn) && prev.elements.has(fqn)) changed.add(fqn);
  };
  for (const r of next.relations) if (prevRel.get(r.id) !== nextRel.get(r.id)) touch(r);
  for (const r of prev.relations) if (!nextRel.has(r.id)) touch(r);
  return { version: next.version, added: added.sort(compareStrings), removed: removed.sort(compareStrings), changed: [...changed].sort(compareStrings) };
}

export function serializeIndexedFile(e: IndexedFile): SerializedIndexedFile {
  const out: SerializedIndexedFile = { fileIR: serializeFileIR(e.fileIR) };
  if (e.syntaxErrors) out.syntaxErrors = e.syntaxErrors;
  return out;
}

export function deserializeIndexedFile(e: SerializedIndexedFile): IndexedFile {
  const out: IndexedFile = { fileIR: deserializeFileIR(e.fileIR) };
  if (Array.isArray(e.syntaxErrors)) out.syntaxErrors = e.syntaxErrors;
  return out;
}

export function createProjectIndex(adapter: Resolver, ctx: ParseContext, l10n?: Localizer): ProjectIndexImpl {
  return new ProjectIndexImpl(adapter, ctx, l10n);
}

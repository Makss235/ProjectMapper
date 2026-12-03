// FR-B1.4 — search over IR elements and notes (MiniSearch). Updated incrementally by IRChange.
import MiniSearch from 'minisearch';
import type { ElementKind, FQN, ImplStatus, IRChange, IRElement, ProjectIR } from '../../shared/ir';
import type { SearchHit } from '../../shared/protocol';
import { moduleFileName } from '../languages/files';

export const SEARCH_LIMIT = 50;

interface SearchDoc {
  id: FQN;
  name: string;
  fqn: string;
  description: string;
  note: string;
  kind: ElementKind;
  status: ImplStatus;
  label: string;
  detail: string;
}

/** Display label of an element: modules use their file names, `__init__.py` packages — the package name. */
export function elementLabel(el: IRElement): string {
  return el.kind === 'module' ? moduleFileName(el) : el.name;
}

/** Splits identifiers so that `HTTPAdapter` is found by `adapter` and `get_redirect` by `redirect`. */
function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const word of text.split(/[^\p{L}\p{N}_]+/u)) {
    if (!word) continue;
    out.push(word);
    const parts = word.split(/_+|(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u).filter(Boolean);
    if (parts.length > 1) out.push(...parts);
  }
  return out;
}

export class SearchIndex {
  private mini = SearchIndex.create();
  private notes: ReadonlyMap<FQN, string> = new Map();

  private static create(): MiniSearch<SearchDoc> {
    return new MiniSearch<SearchDoc>({
      fields: ['name', 'fqn', 'description', 'note'],
      storeFields: ['kind', 'status', 'label', 'detail'],
      tokenize,
      searchOptions: { boost: { name: 3, fqn: 2, description: 1, note: 1 }, prefix: true, fuzzy: 0.2, combineWith: 'AND' },
    });
  }

  private doc(el: IRElement): SearchDoc {
    return {
      id: el.id,
      name: el.name,
      fqn: el.id,
      description: el.description ?? '',
      note: this.notes.get(el.id) ?? '',
      kind: el.kind,
      status: el.status,
      label: elementLabel(el),
      detail: el.parent ?? el.location.file,
    };
  }

  /** Full rebuild (initial load, notes changed). */
  rebuild(ir: Readonly<ProjectIR>, notes: ReadonlyMap<FQN, string> = this.notes): void {
    this.notes = notes;
    this.mini = SearchIndex.create();
    this.mini.addAll([...ir.elements.values()].map((el) => this.doc(el)));
  }

  /** Incremental update after an IRChange. */
  update(ir: Readonly<ProjectIR>, change: IRChange): void {
    for (const id of [...change.removed, ...change.changed]) if (this.mini.has(id)) this.mini.discard(id);
    for (const id of [...change.added, ...change.changed]) {
      const el = ir.elements.get(id);
      if (el) this.mini.add(this.doc(el));
    }
  }

  get size(): number {
    return this.mini.documentCount;
  }

  search(query: string, limit = SEARCH_LIMIT): SearchHit[] {
    const q = query.trim();
    if (q === '') return [];
    return this.mini.search(q).slice(0, limit).map((r) => {
      const d = r as unknown as SearchDoc & { score: number };
      return { fqn: r.id as FQN, kind: d.kind, label: d.label, detail: d.detail, status: d.status, score: r.score };
    });
  }
}

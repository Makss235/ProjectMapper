// FR-D2 — notes in `.diagrams/notes/<moduleFqn>.json` (key = element FQN; for a package — the
// package FQN). Empty text deletes the key, an empty file is deleted. External changes
// (`git pull`) are picked up by a watcher (A2-03).
import * as vscode from 'vscode';
import type { FQN, ProjectIR } from '../../shared/ir';
import type { NotesFile } from '../../shared/storage';
import type { Indexer } from '../indexer';
import { log } from '../log';

export const NOTES_DIR = '.diagrams/notes';

/** Module (or package) FQN whose notes file holds the note of `fqn`. */
export function notesModuleOf(ir: Readonly<ProjectIR>, fqn: FQN): FQN {
  for (let cur: FQN | undefined = fqn; cur !== undefined; cur = ir.elements.get(cur)?.parent) {
    const el = ir.elements.get(cur);
    if (el && (el.kind === 'module' || el.kind === 'package')) return el.id;
    if (!el) break;
  }
  // Unknown element: the longest module prefix known to the IR, else the parent FQN.
  for (let cur = fqn; cur.includes('.');) {
    cur = cur.slice(0, cur.lastIndexOf('.'));
    const k = ir.elements.get(cur)?.kind;
    if (k === 'module' || k === 'package') return cur;
  }
  return fqn.includes('.') ? fqn.slice(0, fqn.lastIndexOf('.')) : fqn;
}

export interface OrphanNote {
  fqn: FQN;
  text: string;
  file: string;
}

export class NotesStore implements vscode.Disposable {
  private notes = new Map<FQN, { text: string; file: string }>();
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;
  private readonly disposables: vscode.Disposable[] = [];
  private versionCounter = 0;
  private loading: Promise<void> = Promise.resolve();

  constructor(private readonly ix: Indexer) {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(ix.rootFolder, `${NOTES_DIR}/*.json`));
    const reload = (): void => void this.load();
    this.disposables.push(watcher, watcher.onDidCreate(reload), watcher.onDidChange(reload), watcher.onDidDelete(reload));
    const off = ix.index.onDidChange(() => this.emitter.fire());
    this.disposables.push({ dispose: off });
  }

  get version(): number {
    return this.versionCounter;
  }

  whenLoaded(): Promise<void> {
    return this.loading;
  }

  load(): Promise<void> {
    this.loading = (async () => {
      const next = new Map<FQN, { text: string; file: string }>();
      const dir = vscode.Uri.joinPath(this.ix.rootFolder.uri, ...NOTES_DIR.split('/'));
      const entries = await vscode.workspace.fs.readDirectory(dir).then((x) => x, () => [] as [string, vscode.FileType][]);
      for (const [name, type] of entries) {
        if (type !== vscode.FileType.File || !name.endsWith('.json')) continue;
        const file = `${NOTES_DIR}/${name}`;
        const data = await this.ix.repoStorage.read(file, 'notes');
        for (const [fqn, text] of Object.entries(data?.notes ?? {})) if (text.trim() !== '') next.set(fqn, { text, file });
      }
      this.notes = next;
      this.versionCounter++;
      this.emitter.fire();
    })().catch((err: unknown) => log.warn('cannot read notes', err));
    return this.loading;
  }

  get(fqn: FQN): string | undefined {
    return this.notes.get(fqn)?.text;
  }

  /** FQN → text of all notes (search, details). */
  all(): ReadonlyMap<FQN, string> {
    return new Map([...this.notes].map(([k, v]) => [k, v.text]));
  }

  /** FQNs with a note (BuildContext.notes). */
  keys(): ReadonlySet<FQN> {
    return new Set(this.notes.keys());
  }

  /** Notes whose element is not in the IR (FR-D2 «Заметки без элемента»). */
  orphans(): OrphanNote[] {
    const ir = this.ix.index.ir;
    return [...this.notes].filter(([fqn]) => !ir.elements.has(fqn)).map(([fqn, v]) => ({ fqn, text: v.text, file: v.file })).sort((a, b) => a.fqn.localeCompare(b.fqn));
  }

  /** Saves a note; empty text deletes it (and the file when it becomes empty). */
  async set(fqn: FQN, text: string): Promise<void> {
    await this.loading;
    const existing = this.notes.get(fqn);
    const file = existing?.file ?? `${NOTES_DIR}/${notesModuleOf(this.ix.index.ir, fqn)}.json`;
    const current = (await this.ix.repoStorage.read(file, 'notes')) ?? { version: 1 as const, notes: {} };
    const notes: Record<FQN, string> = { ...current.notes };
    if (text.trim() === '') delete notes[fqn];
    else notes[fqn] = text;
    if (Object.keys(notes).length === 0) {
      await vscode.workspace.fs.delete(vscode.Uri.joinPath(this.ix.rootFolder.uri, ...file.split('/')), { useTrash: false }).then(undefined, () => undefined);
    } else {
      const data: NotesFile = { version: 1, notes };
      await this.ix.repoStorage.write(file, 'notes', data);
    }
    await this.load();
  }

  /** FR-D2: moves a note to another element. */
  async rebind(from: FQN, to: FQN): Promise<void> {
    const text = this.get(from);
    if (text === undefined) return;
    const target = this.get(to);
    await this.set(to, target ? `${target}\n\n${text}` : text);
    await this.set(from, '');
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.emitter.dispose();
  }
}

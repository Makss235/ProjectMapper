// Holds the analysis of the selected workspace folder: indexer + search index (FR-B1.4).
// Consumers (trees, Panel, commands) subscribe here instead of to a concrete indexer, because the
// indexer is recreated when another root folder is selected (A2-02).
import * as vscode from 'vscode';
import { SearchIndex } from '../core/search/search-index';
import type { DraftService } from './draft/draft-service';
import type { GitAdapter } from './git/git-adapter';
import type { Indexer } from './indexer';
import type { NotesStore } from './notes/notes-store';

export class Analysis implements vscode.Disposable {
  private current: Indexer | undefined;
  private currentDraft: DraftService | undefined;
  private currentNotes: NotesStore | undefined;
  private currentGit: GitAdapter | undefined;
  private notesSubscription: { dispose(): void } | undefined;
  readonly search = new SearchIndex();
  private readonly emitter = new vscode.EventEmitter<Indexer | undefined>();
  /** Fires when the indexer is replaced (another root) — not on IR changes. */
  readonly onDidChangeIndexer = this.emitter.event;
  private unsubscribe: (() => void) | undefined;

  get indexer(): Indexer | undefined {
    return this.current;
  }

  /** Draft of the current root (FR-C1.4). */
  get draft(): DraftService | undefined {
    return this.currentDraft;
  }

  /** Notes of the current root (FR-D2). */
  get notes(): NotesStore | undefined {
    return this.currentNotes;
  }

  /** Git integration of the current root (FR-B6). */
  get git(): GitAdapter | undefined {
    return this.currentGit;
  }

  setIndexer(ix: Indexer | undefined, draft?: DraftService, notes?: NotesStore, git?: GitAdapter): void {
    this.currentGit?.dispose();
    this.currentGit = git;
    this.unsubscribe?.();
    this.currentDraft?.dispose();
    this.currentDraft = draft;
    this.notesSubscription?.dispose();
    this.currentNotes?.dispose();
    this.currentNotes = notes;
    this.notesSubscription = notes?.onDidChange(() => {
      if (ix) this.search.rebuild(ix.index.ir, notes.all());
    });
    this.current = ix;
    this.search.rebuild(ix?.index.ir ?? emptyIr(), notes?.all() ?? new Map());
    this.unsubscribe = ix?.index.onDidChange((c) => {
      if (c.added.length + c.removed.length + c.changed.length > 2000) this.search.rebuild(ix.index.ir);
      else this.search.update(ix.index.ir, c);
    });
    this.emitter.fire(ix);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.currentDraft?.dispose();
    this.notesSubscription?.dispose();
    this.currentNotes?.dispose();
    this.emitter.dispose();
  }
}

function emptyIr(): Parameters<SearchIndex['rebuild']>[0] {
  return { version: 0, language: 'python', sourceRoots: [], elements: new Map(), children: new Map(), relations: [], diagnostics: [] };
}

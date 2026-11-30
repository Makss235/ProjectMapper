// Draft of the analysed root (FR-C1.4): persisted in `draft.json` after every change; conflicts
// (FR-C3) recomputed on every IRChange; context keys and the Changes view badge (FR-C1.6).
import * as vscode from 'vscode';
import { DraftManagerImpl } from '../../core/draft/draft-manager';
import { opFile } from '../../core/draft/ops';
import type { DraftOverlay } from '../../core/draft/overlay';
import type { Draft, DraftConflict, DraftOp, DraftOpView, ValidationResult } from '../../shared/draft';
import type { ProjectIR } from '../../shared/ir';
import { setContextKey } from '../context-keys';
import type { Indexer } from '../indexer';
import { localizer, t } from '../l10n';
import { log } from '../log';

export const DRAFT_FILE = 'draft.json';
export const APPLY_SNAPSHOT_FILE = 'apply-snapshot.json';

export class DraftService implements vscode.Disposable {
  readonly manager: DraftManagerImpl;
  private conflictsCache: DraftConflict[] = [];
  private readonly emitter = new vscode.EventEmitter<void>();
  /** Fires on draft changes and when conflicts change. */
  readonly onDidChange = this.emitter.event;
  private readonly unsubscribe: Array<() => void> = [];
  private saveChain: Promise<void> = Promise.resolve();

  private constructor(private readonly indexer: Indexer, initial: Draft | undefined) {
    this.manager = new DraftManagerImpl(initial, {
      validate: (op, ir, draft) => indexer.adapter.validate(op, ir, draft),
      l10n: localizer(),
    });
    this.unsubscribe.push(
      this.manager.onDidChange(() => {
        this.recompute();
        this.save();
      }),
      indexer.index.onDidChange(() => this.onIrChange()),
    );
    this.recompute();
  }

  static async create(indexer: Indexer): Promise<DraftService> {
    const stored = await indexer.storage.readJson<Draft>(DRAFT_FILE);
    const service = new DraftService(indexer, stored && Array.isArray(stored.ops) ? stored : undefined);
    setContextKey('projectMapper.hasApplySnapshot', !!(await indexer.storage.readJson<unknown>(APPLY_SNAPSHOT_FILE)));
    return service;
  }

  private get ir(): ProjectIR {
    return this.indexer.index.ir;
  }

  get count(): number {
    return this.manager.draft.ops.length;
  }

  get conflicts(): readonly DraftConflict[] {
    return this.conflictsCache;
  }

  get version(): number {
    return this.manager.version;
  }

  overlay(): DraftOverlay {
    return this.manager.overlay(this.ir);
  }

  views(): DraftOpView[] {
    return this.manager.views(this.ir);
  }

  /** Validates (incl. extension-only checks) and adds an operation. */
  add(op: DraftOp): ValidationResult {
    if (op.op === 'addModule') {
      const file = opFile(this.ir, this.manager.draft.ops, op);
      if (this.indexer.exclusionReason(file) === 'excluded') return { errors: [t('The target file is excluded from the analysis')], warnings: [] };
    }
    return this.manager.add(op, this.ir);
  }

  /** FR-C3: `delete` / `removeBase` whose goal is already reached are removed with a message. */
  private onIrChange(): void {
    const auto = this.manager.conflicts(this.ir).filter((c) => c.kind === 'target-missing');
    const removable = auto.filter((c) => {
      const op = this.manager.draft.ops.find((o) => o.id === c.opId);
      return op?.op === 'delete' || op?.op === 'removeBase';
    });
    if (removable.length > 0) {
      for (const c of removable) this.manager.remove(c.opId);
      void vscode.window.showInformationMessage(t('Project Mapper: {0} draft changes were already made in the code and were removed from the draft.', removable.length));
      return; // remove() triggers recompute
    }
    this.recompute();
  }

  private recompute(): void {
    this.conflictsCache = this.manager.conflicts(this.ir);
    setContextKey('projectMapper.draftCount', this.count);
    this.emitter.fire();
  }

  private save(): void {
    const draft = this.manager.draft;
    this.saveChain = this.saveChain.then(() => this.indexer.storage.writeJson(DRAFT_FILE, draft)).catch((err: unknown) => log.warn('cannot save the draft', err));
  }

  dispose(): void {
    for (const u of this.unsubscribe) u();
    this.emitter.dispose();
  }
}

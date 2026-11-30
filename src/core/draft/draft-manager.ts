// §5.4 — Draft manager contract (FR-C1, FR-C3).
import type { Draft, DraftConflict, DraftOp, DraftOpView, ValidationResult } from '../../shared/draft';
import type { FQN, ProjectIR } from '../../shared/ir';
import type { Localizer } from '../l10n';
import { computeConflicts, isApplied } from './conflicts';
import { addedFqn, dependentsOf, draftElements, opFile, targetFqn } from './ops';
import { buildOverlay, type DraftOverlay } from './overlay';

export interface DraftManager {
  readonly draft: Readonly<Draft>;
  add(op: DraftOp, ir: ProjectIR): ValidationResult;   // при errors.length > 0 операция не добавляется
  remove(opId: string): void;
  undo(): void; redo(): void;
  discardAll(): void;
  overlay(ir: ProjectIR): DraftOverlay;                // как черновик меняет вид диаграммы
  conflicts(ir: ProjectIR): DraftConflict[];           // FR-C3
  reconcile(ir: ProjectIR): string[];                  // удалить применённые операции, вернуть их id
  views(ir: ProjectIR): DraftOpView[];
  onDidChange(listener: () => void): () => void;
}

// ── Implementation ──────────────────────────────────────────────────────────

export interface DraftManagerDeps {
  validate(op: DraftOp, ir: ProjectIR, draft: Draft): ValidationResult;
  l10n: Localizer;
}

const MAX_UNDO = 100;

export function emptyDraft(): Draft {
  return { version: 1, createdAt: new Date().toISOString(), ops: [], redo: [] };
}

function clone(ops: readonly DraftOp[]): DraftOp[] {
  return ops.map((o) => JSON.parse(JSON.stringify(o)) as DraftOp);
}

/** Replaces an FQN prefix (`old` itself or `old.*`) — used when a draft element is renamed. */
function rebase(fqn: FQN, oldFqn: FQN, newFqn: FQN): FQN {
  return fqn === oldFqn ? newFqn : fqn.startsWith(`${oldFqn}.`) ? newFqn + fqn.slice(oldFqn.length) : fqn;
}

export class DraftManagerImpl implements DraftManager {
  private state: Draft;
  private past: DraftOp[][] = [];
  private future: DraftOp[][] = [];
  private readonly listeners = new Set<() => void>();
  private versionCounter = 0;

  constructor(initial: Draft | undefined, private readonly deps: DraftManagerDeps) {
    this.state = initial && Array.isArray(initial.ops) ? { ...initial, version: 1, ops: clone(initial.ops), redo: clone(initial.redo ?? []) } : emptyDraft();
    if (this.state.redo.length > 0) this.future = [[...this.state.ops, ...this.state.redo]];
  }

  get draft(): Readonly<Draft> {
    return this.state;
  }

  /** Increases on every change (DraftOverlay.version, model cache key). */
  get version(): number {
    return this.versionCounter;
  }

  private commit(ops: DraftOp[], undoable = true): void {
    if (undoable) {
      this.past.push(this.state.ops);
      if (this.past.length > MAX_UNDO) this.past.shift();
      this.future = [];
    }
    const redo = this.future.length > 0 ? this.future[this.future.length - 1].filter((o) => !ops.some((x) => x.id === o.id)) : [];
    this.state = { ...this.state, ops, redo };
    this.versionCounter++;
    for (const l of [...this.listeners]) l();
  }

  add(op: DraftOp, ir: ProjectIR): ValidationResult {
    const result = this.deps.validate(op, ir, this.state);
    if (result.errors.length > 0) return result;
    const ops = clone(this.state.ops);
    const draftEls = draftElements(ops);
    const addOp = 'target' in op ? draftEls.get(op.target) : undefined;
    if (addOp && (op.op === 'rename' || op.op === 'changeSignature' || op.op === 'changeFieldType' || op.op === 'delete')) {
      // FR-C1.2: operations on elements added in this draft change their add-operation.
      const idx = ops.findIndex((o) => o.id === addOp.id);
      const target = ops[idx];
      if (op.op === 'delete') {
        const fqn = addedFqn(target) as FQN;
        const drop = new Set([target.id, ...this.allDependents(ops, fqn).map((o) => o.id)]);
        this.commit(ops.filter((o) => !drop.has(o.id)));
        return result;
      }
      if (op.op === 'rename' && 'name' in target) {
        const oldFqn = addedFqn(target) as FQN;
        target.name = op.newName;
        const newFqn = addedFqn(target) as FQN;
        for (const o of ops) {
          if (o === target) continue;
          if (o.op === 'addClass') { o.module = rebase(o.module, oldFqn, newFqn); o.bases = o.bases.map((b) => rebase(b, oldFqn, newFqn)); }
          if (o.op === 'addMethod' || o.op === 'addField') o.owner = rebase(o.owner, oldFqn, newFqn);
          if (o.op === 'addModule') o.package = rebase(o.package, oldFqn, newFqn);
          if (o.op === 'addBase' || o.op === 'removeBase') { o.cls = rebase(o.cls, oldFqn, newFqn); o.base = rebase(o.base, oldFqn, newFqn); }
        }
      } else if (op.op === 'changeSignature' && target.op === 'addMethod') {
        target.params = op.params;
        target.returns = op.returns;
      } else if (op.op === 'changeFieldType' && target.op === 'addField') {
        target.type = op.type;
      }
      this.commit(ops);
      return result;
    }
    if (op.op === 'delete') {
      const el = ir.elements.get(op.target);
      const filled: DraftOp = { ...op };
      if (filled.op === 'delete' && el) {
        if (filled.expectBodyHash === undefined && el.bodyHash !== undefined) filled.expectBodyHash = el.bodyHash;
        if (filled.expectSignatureHash === undefined && el.signatureHash !== undefined) filled.expectSignatureHash = el.signatureHash;
      }
      // Operations inside a deleted element are pointless.
      const drop = new Set(this.allDependents(ops, op.target).map((o) => o.id));
      this.commit([...ops.filter((o) => !drop.has(o.id) && !(('target' in o) && o.target === op.target)), filled]);
      return result;
    }
    // Repeated rename / signature / type change of the same element replaces the previous one.
    const replaced = ops.filter((o) => !(o.op === op.op && 'target' in o && 'target' in op && o.target === op.target));
    this.commit([...replaced, op]);
    return result;
  }

  private allDependents(ops: readonly DraftOp[], fqn: FQN): DraftOp[] {
    const out = new Map<string, DraftOp>();
    const stack = [fqn];
    while (stack.length > 0) {
      const cur = stack.pop() as FQN;
      for (const d of dependentsOf(ops, cur)) {
        if (out.has(d.id)) continue;
        out.set(d.id, d);
        const f = addedFqn(d);
        if (f !== undefined) stack.push(f);
      }
    }
    return [...out.values()];
  }

  remove(opId: string): void {
    const op = this.state.ops.find((o) => o.id === opId);
    if (!op) return;
    const fqn = addedFqn(op);
    const drop = new Set([opId, ...(fqn !== undefined ? this.allDependents(this.state.ops, fqn).map((o) => o.id) : [])]);
    this.commit(this.state.ops.filter((o) => !drop.has(o.id)));
  }

  undo(): void {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.state.ops);
    this.commit(prev, false);
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.state.ops);
    this.commit(next, false);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  discardAll(): void {
    if (this.state.ops.length === 0) return;
    this.commit([]);
  }

  overlay(ir: ProjectIR): DraftOverlay {
    return buildOverlay(this.state, ir, this.conflicts(ir), this.versionCounter);
  }

  conflicts(ir: ProjectIR): DraftConflict[] {
    return computeConflicts(this.state, ir, this.deps.l10n);
  }

  reconcile(ir: ProjectIR): string[] {
    const applied = this.state.ops.filter((o) => isApplied(o, ir)).map((o) => o.id);
    if (applied.length > 0) {
      const set = new Set(applied);
      this.commit(this.state.ops.filter((o) => !set.has(o.id)), false);
      this.past = [];
      this.future = [];
    }
    return applied;
  }

  views(ir: ProjectIR): DraftOpView[] {
    const conflicts = new Map(this.conflicts(ir).map((c) => [c.opId, c]));
    return this.state.ops.map((op) => {
      const v: DraftOpView = { opId: op.id, file: opFile(ir, this.state.ops, op), label: this.label(op, ir), kind: op.op === 'delete' || op.op === 'removeBase' ? 'deleted' : op.op.startsWith('add') && op.op !== 'addBase' ? 'added' : 'changed', targetFqn: targetFqn(op) };
      const c = conflicts.get(op.id);
      if (c) v.conflict = c;
      return v;
    });
  }

  private label(op: DraftOp, ir: ProjectIR): string {
    const l = this.deps.l10n;
    const short = (fqn: FQN): string => {
      const parts = fqn.split('.');
      return parts.length >= 2 ? parts.slice(-2).join('.') : fqn;
    };
    const kindName = (fqn: FQN): string => {
      const k = ir.elements.get(fqn)?.kind ?? draftElements(this.state.ops).get(fqn)?.op;
      switch (k) {
        case 'class': case 'addClass': return l.t('class');
        case 'interface': return l.t('interface');
        case 'method': case 'addMethod': return l.t('method');
        case 'function': return l.t('function');
        case 'field': case 'addField': return l.t('field');
        default: return l.t('module');
      }
    };
    switch (op.op) {
      case 'addModule': return l.t('+ module {0}', `${op.name}.py`);
      case 'addClass': return l.t('+ class {0}', op.name);
      case 'addMethod': return l.t('+ method {0}', short(`${op.owner}.${op.name}`));
      case 'addField': return l.t('+ field {0}', short(`${op.owner}.${op.name}`));
      case 'addBase': return l.t('+ base {0} → {1}', short(op.cls), short(op.base));
      case 'removeBase': return l.t('− base {0} → {1}', short(op.cls), short(op.base));
      case 'delete': return l.t('− {0} {1}', kindName(op.target), short(op.target));
      case 'rename': return l.t('~ rename {0} → {1}', short(op.target), op.newName);
      case 'changeSignature': return l.t('~ signature of {0}', short(op.target));
      case 'changeFieldType': return l.t('~ type of {0}: {1}', short(op.target), op.type);
    }
  }

  onDidChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}


// FR-C2.5 — apply the draft: codegen plan + rename provider edits → one WorkspaceEdit with
// `needsConfirmation` (Refactor Preview); snapshot for revert; save; immediate re-parse; reconcile.
// FR-C2.6 — revert the last apply. FR-C1.2 — rename of existing elements via prepareRename.
import * as vscode from 'vscode';
import { hash16 } from '../../core/languages/python/hash';
import type { FileTextProvider } from '../../core/languages/adapter';
import type { FQN, ProjectIR } from '../../shared/ir';
import type { ApplySnapshot } from '../../shared/storage';
import { setContextKey } from '../context-keys';
import { APPLY_SNAPSHOT_FILE, type DraftService } from '../draft/draft-service';
import type { Indexer } from '../indexer';
import { t } from '../l10n';
import { log } from '../log';
import { readSettings } from '../settings';

function textHash(text: string): string {
  return hash16(text);
}

/** Fresh name position of an element (documents may have unsaved edits). */
async function namePosition(ix: Indexer, fqn: FQN): Promise<{ uri: vscode.Uri; position: vscode.Position } | undefined> {
  const el = ix.index.get(fqn);
  if (!el || !el.location.file.endsWith('.py')) return undefined;
  const uri = ix.uriOf(el.location.file);
  const doc = await vscode.workspace.openTextDocument(uri);
  const fresh = ix.adapter.parseFile(el.location.file, doc.getText(), ix.index.parseContext).elements.find((e) => e.id === fqn) ?? el;
  return { uri, position: new vscode.Position(fresh.location.nameRange.startLine, fresh.location.nameRange.startCol) };
}

/** FR-C1.2: renaming an existing element requires a rename provider (prepareRename succeeds). */
export async function canRename(ix: Indexer, fqn: FQN): Promise<boolean> {
  const at = await namePosition(ix, fqn);
  if (!at) return false;
  try {
    const r = await vscode.commands.executeCommand<unknown>('vscode.prepareRename', at.uri, at.position);
    return r !== undefined && r !== null;
  } catch {
    return false;
  }
}

export class EditApplier {
  /** `confirm = false` only for integration tests (Refactor Preview needs a person). */
  constructor(private readonly ix: Indexer, private readonly draft: DraftService, private readonly confirm = true) {}

  async apply(): Promise<boolean> {
    const ir = this.ix.index.ir as ProjectIR;
    const conflicts = this.draft.conflicts.length;
    if (conflicts > 0) {
      void vscode.window.showWarningMessage(t('There are conflicts: {0}. Resolve them in the Changes view.', conflicts));
      return false;
    }
    const ops = [...this.draft.manager.draft.ops];
    if (ops.length === 0) return false;
    const labels = new Map(this.draft.views().map((v) => [v.opId, v.label]));
    const meta = (opId: string): vscode.WorkspaceEditEntryMetadata => ({ needsConfirmation: this.confirm, label: labels.get(opId) ?? opId });

    const docs = new Map<string, vscode.TextDocument>();
    const doc = async (file: string): Promise<vscode.TextDocument> => {
      let d = docs.get(file);
      if (!d) {
        d = await vscode.workspace.openTextDocument(this.ix.uriOf(file));
        docs.set(file, d);
      }
      return d;
    };
    const files: FileTextProvider = {
      getText: async (file) => (await doc(file)).getText(),
      eol: (file) => (docs.get(file)?.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'),
    };
    // Preload documents so that `eol` is known synchronously.
    for (const op of ops) {
      for (const fqn of [('owner' in op ? op.owner : undefined), ('cls' in op ? op.cls : undefined), ('target' in op ? op.target : undefined), ('module' in op ? op.module : undefined)]) {
        const el = fqn !== undefined ? ir.elements.get(fqn) : undefined;
        if (el?.location.file.endsWith('.py')) await doc(el.location.file);
      }
    }
    const plan = await this.ix.adapter.generate(ops.filter((o) => o.op !== 'rename'), ir, files, { stubBody: readSettings().stubBody });
    const edit = new vscode.WorkspaceEdit();
    const touched = new Set<string>();
    const created = new Set<string>();
    for (const e of plan.edits) {
      const range = new vscode.Range(e.range.startLine, e.range.startCol, e.range.endLine, e.range.endCol);
      edit.replace(this.ix.uriOf(e.file), range, e.newText, meta(e.opId));
      touched.add(e.file);
    }
    for (const c of plan.creates) {
      edit.createFile(this.ix.uriOf(c.file), { ignoreIfExists: false, contents: new TextEncoder().encode(c.contents) }, meta(c.opId));
      created.add(c.file);
    }
    for (const op of ops) {
      if (op.op !== 'rename') continue;
      const at = await namePosition(this.ix, op.target);
      if (!at) continue;
      const renameEdit = await vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>('vscode.executeDocumentRenameProvider', at.uri, at.position, op.newName).then(undefined, (err: unknown) => {
        log.warn(`rename of ${op.target} failed`, err);
        return undefined;
      });
      if (!renameEdit) {
        void vscode.window.showWarningMessage(t('No rename provider is available for {0}; the rename is skipped.', op.target));
        continue;
      }
      for (const [uri, edits] of renameEdit.entries()) {
        const rel = this.ix.relativePath(uri);
        if (rel !== undefined) {
          touched.add(rel);
          await doc(rel);
        }
        for (const te of edits) edit.replace(uri, te.range, te.newText, meta(op.id));
      }
    }
    // Snapshot before applying (FR-C2.5 step 4).
    const before = new Map<string, string | null>();
    for (const f of touched) before.set(f, (await doc(f)).getText());
    for (const f of created) before.set(f, null);

    const ok = await vscode.workspace.applyEdit(edit, { isRefactoring: true });
    if (!ok) return false;

    if (readSettings().saveAfterApply) {
      for (const f of [...touched, ...created]) {
        const d = await vscode.workspace.openTextDocument(this.ix.uriOf(f)).then((x) => x, () => undefined);
        if (d?.isDirty) await d.save();
      }
    }
    const snapshot: ApplySnapshot = { appliedAt: new Date().toISOString(), files: {} };
    for (const [f, b] of before) {
      const now = await vscode.workspace.openTextDocument(this.ix.uriOf(f)).then((d) => d.getText(), () => undefined);
      if (now === undefined) continue; // the user unchecked the creation in the preview
      snapshot.files[f] = { before: b, afterHash: textHash(now) };
    }
    await this.ix.storage.writeJson(APPLY_SNAPSHOT_FILE, snapshot);
    setContextKey('projectMapper.hasApplySnapshot', true);
    await this.ix.reparse([...touched, ...created]);
    const removed = this.draft.manager.reconcile(this.ix.index.ir);
    log.info(`Draft applied: ${removed.length} of ${ops.length} operations are in the code now`);
    return true;
  }

  async revertLastApply(): Promise<boolean> {
    const snap = await this.ix.storage.readJson<ApplySnapshot>(APPLY_SNAPSHOT_FILE);
    if (!snap) {
      setContextKey('projectMapper.hasApplySnapshot', false);
      return false;
    }
    const unchanged: string[] = [];
    const changed: string[] = [];
    for (const [file, entry] of Object.entries(snap.files)) {
      const now = await vscode.workspace.openTextDocument(this.ix.uriOf(file)).then((d) => d.getText(), () => undefined);
      if (now !== undefined && textHash(now) === entry.afterHash) unchanged.push(file);
      else changed.push(file);
    }
    if (changed.length > 0) {
      const only = t('Revert unchanged files only');
      const choice = await vscode.window.showWarningMessage(t('Files changed after the apply: {0}', changed.join(', ')), { modal: true }, only);
      if (choice !== only) return false;
    }
    const edit = new vscode.WorkspaceEdit();
    const meta: vscode.WorkspaceEditEntryMetadata = { needsConfirmation: this.confirm, label: t('Revert the last apply') };
    for (const file of unchanged) {
      const uri = this.ix.uriOf(file);
      const entry = snap.files[file];
      if (entry.before === null) {
        edit.deleteFile(uri, { ignoreIfNotExists: true }, meta);
        continue;
      }
      const d = await vscode.workspace.openTextDocument(uri);
      edit.replace(uri, new vscode.Range(d.positionAt(0), d.positionAt(d.getText().length)), entry.before, meta);
    }
    const ok = await vscode.workspace.applyEdit(edit, { isRefactoring: true });
    if (!ok) return false;
    if (readSettings().saveAfterApply) {
      for (const file of unchanged) {
        const d = await vscode.workspace.openTextDocument(this.ix.uriOf(file)).then((x) => x, () => undefined);
        if (d?.isDirty) await d.save();
      }
    }
    await this.ix.storage.delete(APPLY_SNAPSHOT_FILE);
    setContextKey('projectMapper.hasApplySnapshot', false);
    await this.ix.reparse(unchanged);
    return true;
  }
}


// FR-C1.6 «Черновик» (projectMapper.draft): operations grouped by target file, conflict markers,
// badge with the number of operations, click → show on the diagram.
import * as vscode from 'vscode';
import type { DraftOpView } from '../../shared/draft';
import type { DraftService } from '../draft/draft-service';
import { plural, t } from '../l10n';

export type DraftNode = { kind: 'file'; file: string } | { kind: 'op'; view: DraftOpView };

export class DraftTreeProvider implements vscode.TreeDataProvider<DraftNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<DraftNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private service: DraftService | undefined;
  private subscription: vscode.Disposable | undefined;
  private views: DraftOpView[] = [];
  view: vscode.TreeView<DraftNode> | undefined;

  setService(service: DraftService | undefined): void {
    this.subscription?.dispose();
    this.service = service;
    this.subscription = service?.onDidChange(() => this.refresh());
    this.refresh();
  }

  private refresh(): void {
    this.views = this.service?.views() ?? [];
    const n = this.views.length;
    if (this.view) this.view.badge = n > 0 ? { value: n, tooltip: plural(n, 'changes') } : undefined;
    this.emitter.fire(undefined);
  }

  getTreeItem(node: DraftNode): vscode.TreeItem {
    if (node.kind === 'file') {
      const slash = node.file.lastIndexOf('/');
      const item = new vscode.TreeItem(slash < 0 ? node.file : node.file.slice(slash + 1), vscode.TreeItemCollapsibleState.Expanded);
      item.id = `file:${node.file}`;
      item.description = slash < 0 ? '' : node.file.slice(0, slash);
      item.iconPath = vscode.ThemeIcon.File;
      item.resourceUri = vscode.Uri.file(node.file);
      item.contextValue = 'pm.draftFile';
      return item;
    }
    const v = node.view;
    const item = new vscode.TreeItem(v.label, vscode.TreeItemCollapsibleState.None);
    item.id = `op:${v.opId}`;
    item.contextValue = v.conflict ? 'pm.draftOpConflict' : 'pm.draftOp';
    item.iconPath = v.conflict
      ? new vscode.ThemeIcon('warning', new vscode.ThemeColor('editorWarning.foreground'))
      : new vscode.ThemeIcon(v.kind === 'added' ? 'diff-added' : v.kind === 'deleted' ? 'diff-removed' : 'diff-modified');
    item.tooltip = v.conflict ? v.conflict.message : v.label;
    item.command = { command: 'projectMapper.openInPanel', title: t('Open in Panel'), arguments: [v.targetFqn] };
    return item;
  }

  getChildren(node?: DraftNode): DraftNode[] {
    if (!node) {
      const files = [...new Set(this.views.map((v) => v.file))].sort();
      return files.map((file) => ({ kind: 'file', file }));
    }
    if (node.kind === 'file') return this.views.filter((v) => v.file === node.file).map((view) => ({ kind: 'op', view }));
    return [];
  }

  dispose(): void {
    this.subscription?.dispose();
    this.emitter.dispose();
  }
}

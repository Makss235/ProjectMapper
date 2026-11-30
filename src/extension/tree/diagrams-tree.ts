// FR-B1.1 «Диаграммы» (projectMapper.diagrams): flat list of custom diagrams from the manifest.
// Creation / rename / delete come with FR-C6 (stage 6).
import * as vscode from 'vscode';
import type { Scope } from '../../shared/diagram-model';
import type { Manifest } from '../../shared/storage';
import { t } from '../l10n';

export type DiagramsNode = string; // diagram id

export class DiagramsTreeProvider implements vscode.TreeDataProvider<DiagramsNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<DiagramsNode | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private manifest: Manifest | undefined;

  setManifest(manifest: Manifest | undefined): void {
    this.manifest = manifest;
    this.emitter.fire(undefined);
  }

  getTreeItem(id: DiagramsNode): vscode.TreeItem {
    const d = this.manifest?.diagrams.find((x) => x.id === id);
    const item = new vscode.TreeItem(d?.title ?? id, vscode.TreeItemCollapsibleState.None);
    item.id = `diagram:${id}`;
    item.iconPath = new vscode.ThemeIcon('type-hierarchy');
    item.contextValue = 'pm.diagram';
    item.tooltip = d ? `${d.title}\n.diagrams/${d.file}` : id;
    const scope: Scope = { kind: 'custom', diagramId: id };
    item.command = { command: 'projectMapper.openInPanel', title: t('Open in Panel'), arguments: [scope] };
    return item;
  }

  getChildren(id?: DiagramsNode): DiagramsNode[] {
    if (id !== undefined) return [];
    return [...(this.manifest?.diagrams ?? [])].sort((a, b) => a.title.localeCompare(b.title)).map((d) => d.id);
  }

  dispose(): void {
    this.emitter.dispose();
  }
}

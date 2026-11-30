// Analysis commands: `showIR` (T-1.14, debugging), `reindex` (FR-A1.10), `selectRoot` (A2-02).
import * as vscode from 'vscode';
import { projectIRToJson } from '../../core/ir/serialize';
import type { UiState } from '../../shared/storage';
import type { Indexer } from '../indexer';
import { t } from '../l10n';

export const UI_STATE_KEY = 'ui';

export async function showIR(indexer: Indexer | undefined): Promise<void> {
  if (!indexer) {
    void vscode.window.showInformationMessage(t('Project Mapper: open a folder with a Python project first.'));
    return;
  }
  await indexer.whenReady();
  const content = `${JSON.stringify(projectIRToJson(indexer.index.ir), null, 2)}\n`;
  const doc = await vscode.workspace.openTextDocument({ language: 'json', content });
  await vscode.window.showTextDocument(doc, { preview: false });
}

/**
 * ASM-04 / A2-02: one analysed workspace folder. With several folders the choice is stored in
 * `workspaceState['ui'].selectedRoot`; `ask` forces the QuickPick (command `selectRoot`).
 */
export async function pickRoot(context: vscode.ExtensionContext, ask: boolean): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (folders.length === 0) return undefined;
  if (folders.length === 1) return folders[0];
  const ui = context.workspaceState.get<UiState>(UI_STATE_KEY) ?? {};
  const stored = folders.find((f) => f.uri.toString() === ui.selectedRoot);
  if (stored && !ask) return stored;
  const picked = await vscode.window.showQuickPick(
    folders.map((f) => ({ label: f.name, description: f.uri.fsPath, folder: f })),
    { title: t('Project Mapper: select the folder to analyze'), placeHolder: t('The workspace has several folders; Project Mapper analyzes one of them') },
  );
  const folder = picked?.folder ?? stored ?? (ask ? undefined : folders[0]);
  if (folder) await context.workspaceState.update(UI_STATE_KEY, { ...ui, selectedRoot: folder.uri.toString() } satisfies UiState);
  return folder;
}

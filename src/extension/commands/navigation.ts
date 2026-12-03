// FR-B3 (diagram → code), FR-B1.4 (findElement QuickPick), FR-B1.1 (toggleTests).
import * as vscode from 'vscode';
import type { FQN, IRElement } from '../../shared/ir';
import type { SearchHit } from '../../shared/protocol';
import type { Analysis } from '../analysis';
import { t } from '../l10n';
import { iconId } from '../tree/modules-tree';
import { sourceLanguage } from '../../core/languages/files';

const SEARCH_DEBOUNCE_MS = 150;

/** Accepts an FQN or a tree argument (FQN string); anything else → undefined. */
export function fqnArg(arg: unknown): FQN | undefined {
  return typeof arg === 'string' ? arg : undefined;
}

/**
 * Opens the code of an element at its name (FR-B3). If the Panel is the active tab of the active
 * group, the code opens in the neighbouring column so that the Panel stays visible.
 */
export async function goToCode(analysis: Analysis, fqn: FQN | undefined, panelColumn?: vscode.ViewColumn): Promise<void> {
  const ix = analysis.indexer;
  const el = fqn !== undefined ? ix?.index.get(fqn) : undefined;
  if (!ix || !el) {
    void vscode.window.showWarningMessage(t('Project Mapper: element {0} is not found in the code.', fqn ?? ''));
    return;
  }
  const uri = ix.uriOf(el.location.file);
  if (!sourceLanguage(el.location.file)) {
    await vscode.commands.executeCommand('revealInExplorer', uri);
    return;
  }
  const r = el.location.nameRange;
  const selection = el.kind === 'module' || el.kind === 'package' ? new vscode.Range(0, 0, 0, 0) : new vscode.Range(r.startLine, r.startCol, r.endLine, r.endCol);
  const activeColumn = vscode.window.tabGroups.activeTabGroup.viewColumn;
  const viewColumn = panelColumn !== undefined && panelColumn === activeColumn ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
  await vscode.window.showTextDocument(uri, { selection, viewColumn, preserveFocus: false });
}

interface HitItem extends vscode.QuickPickItem {
  fqn: FQN;
}

function hitItem(hit: SearchHit, el: IRElement | undefined): HitItem {
  const icon = el ? iconId(el) : 'symbol-misc';
  return { label: `$(${icon}) ${hit.label}`, description: hit.detail, fqn: hit.fqn };
}

/** `projectMapper.findElement`: QuickPick over the search index; the choice is opened in the Panel. */
export async function findElement(analysis: Analysis, open: (fqn: FQN) => Promise<void>): Promise<void> {
  const ix = analysis.indexer;
  if (!ix) {
    void vscode.window.showInformationMessage(t('Project Mapper: open a project folder first.'));
    return;
  }
  await ix.whenReady();
  const qp = vscode.window.createQuickPick<HitItem>();
  qp.placeholder = t('Search classes, methods, functions, modules…');
  qp.matchOnDescription = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (value: string): void => {
    qp.items = analysis.search.search(value).map((h) => hitItem(h, ix.index.get(h.fqn)));
  };
  const picked = await new Promise<HitItem | undefined>((resolve) => {
    qp.onDidChangeValue((v) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => run(v), SEARCH_DEBOUNCE_MS);
    });
    qp.onDidAccept(() => resolve(qp.selectedItems[0]));
    qp.onDidHide(() => resolve(undefined));
    qp.show();
  });
  if (timer) clearTimeout(timer);
  qp.dispose();
  if (picked) await open(picked.fqn);
}

/** `projectMapper.toggleTests`: flips `projectMapper.includeTests` for the workspace. */
export async function toggleTests(scope: vscode.Uri | undefined): Promise<void> {
  const c = vscode.workspace.getConfiguration('projectMapper', scope);
  const current = c.get<boolean>('includeTests') === true;
  await c.update('includeTests', !current, vscode.ConfigurationTarget.Workspace);
}

/**
 * FR-B3 code → diagram: the deepest element at the cursor is shown on its level (method / field /
 * class → class level, function → module level, otherwise the module of the file).
 */
export async function revealInDiagram(analysis: Analysis, open: (fqn: FQN) => Promise<void>): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const ix = analysis.indexer;
  if (!editor || !ix) return;
  await ix.whenReady();
  const path = ix.relativePath(editor.document.uri);
  const reason = path === undefined ? 'outside' : ix.exclusionReason(path);
  if (path === undefined || reason !== undefined) {
    const why = reason === 'excluded' ? t('it matches the exclusions (projectMapper.exclude, files.exclude or test patterns)') : reason === 'unsupported' ? t('it is not a supported source file') : t('it is outside the analysed folder');
    void vscode.window.showInformationMessage(t('File is not analysed: {0}', why));
    return;
  }
  const pos = editor.selection.active;
  const el = ix.index.elementAt(path, pos.line, pos.character);
  if (!el) {
    void vscode.window.showInformationMessage(t('File is not analysed: {0}', t('it was not indexed yet')));
    return;
  }
  await open(el.id);
}

/** FR-B1.1 multi-select: classes selected in the tree → temporary `selection` diagram. */
export function selectionFqns(analysis: Analysis, arg: unknown, args: unknown): FQN[] {
  const list = Array.isArray(args) ? args : [arg];
  const ix = analysis.indexer;
  return [...new Set(list.filter((x): x is string => typeof x === 'string'))].filter((fqn) => {
    const k = ix?.index.get(fqn)?.kind;
    return k === 'class' || k === 'interface' || k === 'module' || k === 'package';
  });
}

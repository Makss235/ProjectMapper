// Extension entry point. Activation is implicit (FR-E1): contributed views / commands, plus
// `onWebviewPanel:projectMapper.panel` to restore the Panel after a restart (FR-E5).
import * as vscode from 'vscode';
import { Analysis } from './analysis';
import { pickRoot, showIR } from './commands/analysis';
import { fqnArg, findElement, goToCode, revealInDiagram, selectionFqns, toggleTests } from './commands/navigation';
import { setContextKey } from './context-keys';
import { EditApplier } from './apply/edit-applier';
import { CustomDiagrams } from './diagrams/custom-diagrams';
import { DraftService } from './draft/draft-service';
import { CompareController } from './compare/compare-controller';
import { GitAdapter } from './git/git-adapter';
import { Indexer } from './indexer';
import { NotesStore } from './notes/notes-store';
import { t } from './l10n';
import { guard, initLog, log } from './log';
import { PANEL_VIEW_TYPE, PanelController } from './panel/panel-controller';
import { isScope } from './panel/protocol-guards';
import { readSettings } from './settings';
import { DiagramsTreeProvider } from './tree/diagrams-tree';
import { DraftTreeProvider } from './tree/draft-tree';
import { ModulesTreeProvider, ORPHAN_PREFIX } from './tree/modules-tree';

/** API returned from `activate` — used by integration tests only. */
export interface ProjectMapperTestApi {
  readonly panel: Pick<PanelController, 'isOpen' | 'whenReady' | 'current' | 'nextShow' | 'webviewLog' | 'exportMermaid' | 'lastDetails'>;
  /** Current indexer (undefined without an open folder). */
  readonly indexer: () => Indexer | undefined;
  readonly analysis: Analysis;
  readonly modulesTree: ModulesTreeProvider;
  /** Applies / reverts the draft without Refactor Preview (tests only). */
  readonly applyDraftForTests: (revert?: boolean) => Promise<boolean>;
  readonly compare: Pick<CompareController, 'compare' | 'nextShow'>;
}

let indexer: Indexer | undefined;

export function activate(context: vscode.ExtensionContext): ProjectMapperTestApi {
  initLog(context);
  const rawVersion = (context.extension.packageJSON as { version?: unknown }).version;
  const version = typeof rawVersion === 'string' ? rawVersion : '';
  log.info(`ProjectMapper ${version} activating (VS Code ${vscode.version}, ${vscode.env.language})`);

  const settings = readSettings();
  setContextKey('projectMapper.ready', false);
  setContextKey('projectMapper.noFiles', false);
  setContextKey('projectMapper.gitAvailable', false);
  setContextKey('projectMapper.draftCount', 0);
  setContextKey('projectMapper.hasApplySnapshot', false);
  setContextKey('projectMapper.testsVisible', settings.includeTests);
  setContextKey('projectMapper.panelFocused', false);

  const analysis = new Analysis();
  const panel = new PanelController(context, analysis);
  const compare = new CompareController(context, analysis);
  context.subscriptions.push(compare);
  const modulesTree = new ModulesTreeProvider(() => ({ stubColor: readSettings().stubColor }));
  const diagramsTree = new DiagramsTreeProvider();
  context.subscriptions.push(analysis, panel, modulesTree, diagramsTree);

  const draftTree = new DraftTreeProvider();
  const draftView = vscode.window.createTreeView('projectMapper.draft', { treeDataProvider: draftTree });
  draftTree.view = draftView;
  context.subscriptions.push(draftTree);
  const modulesView = vscode.window.createTreeView('projectMapper.modules', { treeDataProvider: modulesTree, showCollapseAll: true, canSelectMany: true });
  const updateTestsMessage = (): void => {
    const visible = readSettings().includeTests;
    setContextKey('projectMapper.testsVisible', visible);
    modulesView.message = visible ? undefined : t('Test files are hidden');
  };
  updateTestsMessage();
  context.subscriptions.push(
    modulesView,
    vscode.window.createTreeView('projectMapper.diagrams', { treeDataProvider: diagramsTree }),
    draftView,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('projectMapper.includeTests')) updateTestsMessage();
      if (e.affectsConfiguration('projectMapper.stubColor')) modulesTree.refreshAll();
    }),
  );

  let manifestSubscription: vscode.Disposable | undefined;
  context.subscriptions.push(
    analysis.onDidChangeIndexer((ix) => {
      modulesTree.setIndex(ix?.index);
      manifestSubscription?.dispose();
      manifestSubscription = ix?.onDidChangeManifest((m) => {
        diagramsTree.setManifest(m);
        void panel.onDiagramsChanged();
      });
      diagramsTree.setManifest(ix?.currentManifest);
    }),
    { dispose: () => { manifestSubscription?.dispose(); } },
  );

  // FR-A1 / A2-01: analysis needs an open folder (and workspace storage for the cache).
  const startIndexer = async (askRoot: boolean): Promise<void> => {
    const storageUri = context.storageUri;
    if (!storageUri) {
      log.info('No folder is open: code analysis is not started');
      return;
    }
    const root = await pickRoot(context, askRoot);
    if (!root) return;
    if (indexer) {
      await indexer.flushCache();
      indexer.dispose();
    }
    const next = new Indexer(context, root, storageUri, version);
    indexer = next;
    const draft = await DraftService.create(next);
    const notes = new NotesStore(next);
    const git = new GitAdapter(next);
    analysis.setIndexer(next, draft, notes, git);
    modulesTree.setNotes(notes);
    modulesTree.setGit(git);
    void notes.load();
    draftTree.setService(draft);
    await next.start({ dropCache: askRoot });
    void git.start();
  };

  const openTarget = async (arg: unknown): Promise<void> => {
    const fqn = fqnArg(arg);
    if (fqn !== undefined) await panel.openElement(fqn);
    else if (isScope(arg)) await panel.openScope(arg);
    else panel.show();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('projectMapper.openMap', guard('openMap', () => panel.show())),
    vscode.commands.registerCommand('projectMapper.openInPanel', guard('openInPanel', openTarget)),
    vscode.commands.registerCommand('projectMapper.goToCode', guard('goToCode', (arg: unknown) => goToCode(analysis, fqnArg(arg) ?? modulesView.selection[0], panel.viewColumn))),
    vscode.commands.registerCommand('projectMapper.findElement', guard('findElement', () => findElement(analysis, (fqn) => panel.openElement(fqn)))),
    vscode.commands.registerCommand('projectMapper.toggleTests', guard('toggleTests', () => toggleTests(indexer?.rootFolder.uri))),
    vscode.commands.registerCommand('projectMapper.revealInDiagram', guard('revealInDiagram', () => revealInDiagram(analysis, (fqn) => panel.openElement(fqn)))),
    vscode.commands.registerCommand('projectMapper.openSelection', guard('openSelection', async (arg: unknown, args: unknown) => {
      const fqns = selectionFqns(analysis, arg, args ?? modulesView.selection);
      if (fqns.length === 0) return;
      await panel.openScope({ kind: 'selection', fqns });
    })),
    vscode.commands.registerCommand('projectMapper.exportMermaid', guard('exportMermaid', () => panel.exportMermaid(undefined))),
    vscode.commands.registerCommand('projectMapper.exportSvg', guard('exportSvg', () => panel.requestExport('svg'))),
    vscode.commands.registerCommand('projectMapper.exportPng', guard('exportPng', () => panel.requestExport('png'))),
    vscode.commands.registerCommand('projectMapper.draft.apply', guard('draft.apply', async () => {
      const ix = analysis.indexer;
      const draft = analysis.draft;
      if (!ix || !draft) return;
      await new EditApplier(ix, draft).apply();
    })),
    vscode.commands.registerCommand('projectMapper.draft.discardAll', guard('draft.discardAll', async () => {
      const draft = analysis.draft;
      if (!draft || draft.count === 0) return;
      const yes = t('Discard All');
      const choice = await vscode.window.showWarningMessage(t('Discard all {0} draft changes?', draft.count), { modal: true }, yes);
      if (choice === yes) draft.manager.discardAll();
    })),
    vscode.commands.registerCommand('projectMapper.draft.discardItem', guard('draft.discardItem', (node: unknown) => {
      const opId = node && typeof node === 'object' && 'view' in node ? (node as { view: { opId: string } }).view.opId : undefined;
      if (opId) analysis.draft?.manager.remove(opId);
    })),
    vscode.commands.registerCommand('projectMapper.draft.revertLastApply', guard('draft.revertLastApply', async () => {
      const ix = analysis.indexer;
      const draft = analysis.draft;
      if (!ix || !draft) return;
      await new EditApplier(ix, draft).revertLastApply();
    })),
    vscode.commands.registerCommand('projectMapper.newDiagram', guard('newDiagram', async () => {
      const ix = analysis.indexer;
      if (!ix) return;
      const title = await CustomDiagrams.askTitle();
      if (!title) return;
      const id = await new CustomDiagrams(ix).create(title);
      await panel.openScope({ kind: 'custom', diagramId: id });
    })),
    vscode.commands.registerCommand('projectMapper.renameDiagram', guard('renameDiagram', async (id: unknown) => {
      const ix = analysis.indexer;
      if (!ix || typeof id !== 'string') return;
      const current = ix.currentManifest?.diagrams.find((d) => d.id === id);
      const title = await CustomDiagrams.askTitle(current?.title);
      if (title) await new CustomDiagrams(ix).rename(id, title);
    })),
    vscode.commands.registerCommand('projectMapper.deleteDiagram', guard('deleteDiagram', async (id: unknown) => {
      const ix = analysis.indexer;
      if (!ix || typeof id !== 'string') return;
      const current = ix.currentManifest?.diagrams.find((d) => d.id === id);
      const yes = t('Delete');
      const choice = await vscode.window.showWarningMessage(t('Delete the diagram "{0}"? The code is not changed.', current?.title ?? id), { modal: true }, yes);
      if (choice === yes) await new CustomDiagrams(ix).delete(id);
    })),
    vscode.commands.registerCommand('projectMapper.addToDiagram', guard('addToDiagram', async (arg: unknown, args: unknown) => {
      const fqns = selectionFqns(analysis, arg, args ?? modulesView.selection);
      await panel.addToDiagram('', fqns);
    })),
    vscode.commands.registerCommand('projectMapper.note.edit', guard('note.edit', async (arg: unknown) => {
      const fqn = fqnArg(arg) ?? modulesView.selection[0];
      if (fqn) await panel.openElement(fqn);
    })),
    vscode.commands.registerCommand('projectMapper.note.delete', guard('note.delete', async (arg: unknown) => {
      const fqn = orphanArg(arg);
      const notes = analysis.notes;
      if (!fqn || !notes) return;
      const yes = t('Delete');
      if ((await vscode.window.showWarningMessage(t('Delete the note of {0}?', fqn), { modal: true }, yes)) === yes) await notes.set(fqn, '');
    })),
    vscode.commands.registerCommand('projectMapper.note.rebind', guard('note.rebind', async (arg: unknown) => {
      const fqn = orphanArg(arg);
      const notes = analysis.notes;
      const ix = analysis.indexer;
      if (!fqn || !notes || !ix) return;
      const target = await pickElementLike(ix, fqn);
      if (target) await notes.rebind(fqn, target);
    })),
    vscode.commands.registerCommand('projectMapper.git.compareRevisions', guard('compareRevisions', () => compare.pickAndCompare())),
    vscode.commands.registerCommand('projectMapper.showIR', guard('showIR', () => showIR(indexer))),
    vscode.commands.registerCommand('projectMapper.reindex', guard('reindex', () => indexer?.reindex())),
    vscode.commands.registerCommand('projectMapper.selectRoot', guard('selectRoot', () => startIndexer(true))),
    vscode.window.registerWebviewPanelSerializer(PANEL_VIEW_TYPE, {
      deserializeWebviewPanel: (webviewPanel: vscode.WebviewPanel, state: unknown) => {
        panel.restore(webviewPanel, state);
        return Promise.resolve();
      },
    }),
    { dispose: () => indexer?.dispose() },
  );
  void guard('startIndexer', () => startIndexer(false))();

  log.info('ProjectMapper activated');
  const applyDraftForTests = async (revert = false): Promise<boolean> => {
    const ix = analysis.indexer;
    const draft = analysis.draft;
    if (!ix || !draft) return false;
    const applier = new EditApplier(ix, draft, false);
    return revert ? applier.revertLastApply() : applier.apply();
  };
  return { panel, indexer: () => indexer, analysis, modulesTree, applyDraftForTests, compare };
}

/** Tree argument of an orphan note: `orphan:<fqn>`. */
function orphanArg(arg: unknown): string | undefined {
  return typeof arg === 'string' && arg.startsWith(ORPHAN_PREFIX) ? arg.slice(ORPHAN_PREFIX.length) : undefined;
}

/** FR-D2 rebind: QuickPick of all elements sorted by name similarity to the old FQN. */
async function pickElementLike(ix: Indexer, fqn: string): Promise<string | undefined> {
  const name = fqn.slice(fqn.lastIndexOf('.') + 1).toLowerCase();
  const score = (s: string): number => {
    const n = s.toLowerCase();
    if (n === name) return 0;
    if (n.includes(name) || name.includes(n)) return 1;
    let common = 0;
    while (common < Math.min(n.length, name.length) && n[common] === name[common]) common++;
    return 2 + (1 - common / Math.max(n.length, name.length));
  };
  const items = [...ix.index.ir.elements.values()]
    .map((e) => ({ label: e.name, description: e.id, fqn: e.id, s: score(e.name) }))
    .sort((a, b) => a.s - b.s || a.description.localeCompare(b.description));
  const picked = await vscode.window.showQuickPick(items, { title: t('Bind the note to an element'), matchOnDescription: true });
  return picked?.fqn;
}

export async function deactivate(): Promise<void> {
  // FR-A1.10: the IR cache is also written on deactivate.
  await indexer?.flushCache();
}

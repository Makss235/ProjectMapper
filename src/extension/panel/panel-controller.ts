// Panel (FR-B1.2): one WebviewPanel per window, `reveal` on repeated open. Handles the webview
// protocol (§5.5): navigation, selection → details, search, positions, code navigation, export;
// keeps the diagram live on IR changes (FR-B4).
import * as vscode from 'vscode';
import { buildDetails } from '../../core/diagrams/details';
import { overlaidIr } from '../../core/draft/overlay';
import type { DiagramType, ViewOptions } from '../../core/diagrams/diagram-type';
import { ModelCache } from '../../core/diagrams/model-cache';
import { createDiagramTypes } from '../../core/diagrams/registry';
import { isModelAffected, nearestExistingScope, normalizeScope, projectScope, sameScope, scopeExists, scopeFromKey, scopeKey, scopeOfElement } from '../../core/diagrams/uml-class/levels';
import { toMermaidMarkdown } from '../../core/diagrams/uml-class/mermaid';
import type { DiagramModel, GitMark, Positions, Scope } from '../../shared/diagram-model';
import { ROOT_FQN, type FQN, type IRChange, type ProjectIR } from '../../shared/ir';
import { PROTOCOL_VERSION, type ElementDetails, type ToExtension, type ToWebview } from '../../shared/protocol';
import type { DraftOp, ValidationResult } from '../../shared/draft';
import type { CustomDiagram, UiState } from '../../shared/storage';
import type { Analysis } from '../analysis';
import { canRename } from '../apply/edit-applier';
import { CustomDiagrams } from '../diagrams/custom-diagrams';
import { UI_STATE_KEY } from '../commands/analysis';
import { goToCode } from '../commands/navigation';
import { setContextKey } from '../context-keys';
import type { Indexer } from '../indexer';
import { locale, localizer, t, webviewStrings } from '../l10n';
import { log } from '../log';
import { readSettings, toViewSettings } from '../settings';
import { buildHtml, localResourceRoots } from './html';
import { PositionsStore } from './positions-store';
import { isScope, parseToExtension } from './protocol-guards';

export const PANEL_VIEW_TYPE = 'projectMapper.panel';
/** Commands the webview may run through `command:` links (settings, the Changes view). */
const COMMAND_URIS = ['workbench.action.openSettings', 'workbench.view.extension.projectMapperChanges'];

function emptyIr(): ProjectIR {
  return { version: 0, language: 'python', sourceRoots: [], elements: new Map(), children: new Map(), relations: [], diagnostics: [] };
}

export class PanelController implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private ready = false;
  private queue: ToWebview[] = [];
  private readyWaiters: Array<() => void> = [];
  private readonly disposables: vscode.Disposable[] = [];
  private panelDisposables: vscode.Disposable[] = [];
  private readonly types: Map<string, DiagramType>;
  private readonly cache = new ModelCache();
  private scope: Scope | undefined;
  private model: DiagramModel | undefined;
  private selected: FQN | null = null;
  private positions: PositionsStore | undefined;
  private unsubscribeIndex: (() => void) | undefined;
  private showWaiters: Array<(m: DiagramModel) => void> = [];
  private customDiagram: CustomDiagram | undefined;
  private draftSubscription: vscode.Disposable | undefined;
  /** Sequence number of the latest 
avigate call. */
  private navSeq = 0;
  /** openElement / openScope waiting for the webview (wins over «show the last scope»). */
  private pendingOpen: { fqn?: FQN; scope?: Scope } | undefined;

  constructor(private readonly context: vscode.ExtensionContext, private readonly analysis: Analysis) {
    this.types = createDiagramTypes(localizer());
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration('projectMapper')) return;
        this.post({ type: 'settings/changed', settings: toViewSettings(readSettings(), false) });
        this.cache.clear();
        this.refresh();
      }),
      analysis.onDidChangeIndexer((ix) => this.attachIndexer(ix)),
    );
    this.attachIndexer(analysis.indexer);
  }

  get isOpen(): boolean {
    return this.panel !== undefined;
  }

  get viewColumn(): vscode.ViewColumn | undefined {
    return this.panel?.viewColumn;
  }

  /** Current scope and model (integration tests, export commands). */
  get current(): { scope: Scope | undefined; model: DiagramModel | undefined; selected: FQN | null } {
    return { scope: this.scope, model: this.model, selected: this.selected };
  }

  /** Resolves with the next model sent with `diagram/show` (integration tests). */
  nextShow(): Promise<DiagramModel> {
    return new Promise((resolve) => this.showWaiters.push(resolve));
  }

  private get uml(): DiagramType {
    const type = this.types.get('uml-class');
    if (!type) throw new Error('diagram type uml-class is not registered');
    return type;
  }

  private get ir(): Readonly<ProjectIR> {
    return this.analysis.indexer?.index.ir ?? emptyIr();
  }

  private attachIndexer(ix: Indexer | undefined): void {
    this.unsubscribeIndex?.();
    this.draftSubscription?.dispose();
    const subs = [
      this.analysis.draft?.onDidChange(() => this.safely('draft change', () => {
        this.refresh();
        this.postDraftState();
      })),
      this.analysis.notes?.onDidChange(() => this.safely('notes change', () => {
        this.notesVersion = this.analysis.notes?.version ?? 0;
        this.refresh();
      })),
      this.analysis.git?.onDidChange(() => this.safely('git change', () => {
        this.gitVersion = this.analysis.git?.version ?? 0;
        this.refresh();
      })),
    ];
    this.draftSubscription = { dispose: () => { for (const d of subs) d?.dispose(); } };
    this.cache.clear();
    this.positions = ix ? new PositionsStore(ix.storage) : undefined;
    this.unsubscribeIndex = ix?.index.onDidChange((c) => this.onIrChange(c));
    if (this.scope && this.scope.kind !== 'custom' && this.scope.kind !== 'selection') this.scope = undefined;
    if (this.panel && this.ready) void this.showCurrent();
  }

  // ── opening ──────────────────────────────────────────────────────────────

  /** Opens the panel or reveals the existing one. */
  show(): void {
    if (this.panel) {
      this.panel.reveal(undefined, false);
      return;
    }
    const panel = vscode.window.createWebviewPanel(PANEL_VIEW_TYPE, t('Project Mapper'), vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: false,
      enableCommandUris: COMMAND_URIS,
      localResourceRoots: localResourceRoots(this.context.extensionUri),
    });
    this.attach(panel);
  }

  /** Opens the Panel on the level where the element is visible and selects it (FR-B1.1, FR-B1.4). */
  async openElement(fqn: FQN): Promise<void> {
    const request = { fqn };
    this.pendingOpen = request;
    this.show();
    await this.whenReady();
    await this.analysis.indexer?.whenReady();
    if (this.pendingOpen !== request) return; // a newer request replaced this one
    this.pendingOpen = undefined;
    const scope = scopeOfElement(this.ir, fqn);
    if (!scope) {
      void vscode.window.showWarningMessage(t('Project Mapper: element {0} is not found in the code.', fqn));
      return;
    }
    if (this.scope && sameScope(this.scope, scope) && this.model) {
      this.post({ type: 'focus', fqn });
      this.selected = fqn;
      this.sendDetails();
      return;
    }
    await this.navigate(scope, fqn);
  }

  /** Opens the Panel on a scope. */
  async openScope(scope: Scope): Promise<void> {
    const request = { scope };
    this.pendingOpen = request;
    this.show();
    await this.whenReady();
    await this.analysis.indexer?.whenReady();
    if (this.pendingOpen !== request) return;
    this.pendingOpen = undefined;
    await this.navigate(scope);
  }

  /** Restores a panel after a VS Code restart (FR-E5, registered through the serializer). */
  restore(panel: vscode.WebviewPanel, state?: unknown): void {
    if (this.panel && this.panel !== panel) {
      panel.dispose();
      this.panel.reveal();
      return;
    }
    const st = state && typeof state === 'object' ? (state as { scopeKey?: unknown; selected?: unknown }) : {};
    const restored = scopeFromKey(typeof st.scopeKey === 'string' ? st.scopeKey : undefined);
    if (restored) this.scope = restored;
    if (typeof st.selected === 'string') this.selected = st.selected;
    panel.webview.options = { enableScripts: true, enableCommandUris: COMMAND_URIS, localResourceRoots: localResourceRoots(this.context.extensionUri) };
    this.attach(panel);
  }

  /** Sends a message to the webview; messages are queued until the webview reports `ready` (PROTO-01). */
  post(message: ToWebview): void {
    if (!this.panel) return;
    if (!this.ready) {
      if (message.type !== 'init') this.queue.push(message);
      return;
    }
    void this.panel.webview.postMessage(message);
  }

  /** Resolves when the webview has sent `ready` and received `init` (used by integration tests). */
  whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise((resolve) => this.readyWaiters.push(resolve));
  }

  private attach(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    this.ready = false;
    this.queue = [];
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'icon.svg');
    panel.webview.html = buildHtml(panel.webview, this.context.extensionUri, { panel: 'main', title: t('Project Mapper'), lang: locale() });
    this.panelDisposables.push(
      panel.webview.onDidReceiveMessage((raw: unknown) => this.onMessage(raw)),
      panel.onDidChangeViewState((e) => setContextKey('projectMapper.panelFocused', e.webviewPanel.active)),
      panel.onDidDispose(() => this.onDisposed()),
    );
    setContextKey('projectMapper.panelFocused', panel.active);
  }

  private onDisposed(): void {
    this.panel = undefined;
    this.ready = false;
    this.queue = [];
    this.model = undefined;
    for (const d of this.panelDisposables) d.dispose();
    this.panelDisposables = [];
    setContextKey('projectMapper.panelFocused', false);
    void this.positions?.flush();
  }

  // ── messages ─────────────────────────────────────────────────────────────

  private onMessage(raw: unknown): void {
    const msg = parseToExtension(raw);
    if (!msg) {
      log.warn('Ignored invalid message from webview', raw);
      return;
    }
    void this.handle(msg).catch((err: unknown) => log.error(`[panel] ${msg.type} failed`, err));
  }

  private async handle(msg: ToExtension): Promise<void> {
    switch (msg.type) {
      case 'ready':
        this.onReady();
        return;
      case 'log':
        this.onWebviewLog(msg.level, msg.message, msg.stack);
        return;
      case 'navigate':
        await this.navigate(msg.scope, msg.focus);
        return;
      case 'select':
        this.selected = msg.fqn;
        this.sendDetails();
        return;
      case 'openInEditor':
        await goToCode(this.analysis, msg.fqn, this.panel?.viewColumn);
        return;
      case 'search':
        this.post({ type: 'search/results', requestId: msg.requestId, hits: this.analysis.search.search(msg.query) });
        return;
      case 'positions/save':
        await this.positions?.set(msg.scopeKey, msg.positions);
        return;
      case 'positions/reset':
        await this.positions?.reset(msg.scopeKey);
        return;
      case 'export/mermaid':
        await this.exportMermaid(msg.target);
        return;
      case 'export/file':
        await this.saveExport(msg.format, msg.dataBase64);
        return;
      case 'diagram/removeElement':
        await this.removeFromCustomDiagram(msg.diagramId, msg.fqn);
        return;
      case 'draft/add':
        this.post({ type: 'draft/validation', requestId: msg.requestId, result: await this.addDraftOp(msg.op) });
        return;
      case 'draft/remove':
        this.analysis.draft?.manager.remove(msg.opId);
        return;
      case 'draft/undo':
        this.analysis.draft?.manager.undo();
        return;
      case 'draft/redo':
        this.analysis.draft?.manager.redo();
        return;
      case 'draft/apply':
        await vscode.commands.executeCommand('projectMapper.draft.apply');
        return;
      case 'draft/discardAll':
        await vscode.commands.executeCommand('projectMapper.draft.discardAll');
        return;
      case 'note/save':
        await this.analysis.notes?.set(msg.fqn, msg.text);
        this.sendDetails();
        return;
      case 'diagram/create':
        await this.createDiagram(msg.title);
        return;
      case 'diagram/addElements':
        await this.addToDiagram(msg.diagramId, msg.fqns);
        return;
      default:
        await this.handleExtra(msg);
    }
  }

  /** FR-C1: validates and adds a draft operation; renames of code elements need a rename provider. */
  private async addDraftOp(op: DraftOp): Promise<ValidationResult> {
    const draft = this.analysis.draft;
    const ix = this.analysis.indexer;
    if (!draft || !ix) return { errors: [t('Project Mapper: open a folder with a Python project first.')], warnings: [] };
    if (op.op === 'addClass' && op.module === '') {
      // FR-C1.2: on custom / selection diagrams the module is chosen with a QuickPick.
      const module = await this.pickModule();
      if (module === undefined) return { errors: [t('No module selected')], warnings: [] };
      op = { ...op, module };
    }
    if (op.op === 'rename' && ix.index.get(op.target) && !(await canRename(ix, op.target))) {
      return { errors: [t('Renaming needs a rename provider for Python (for example, Pylance)')], warnings: [] };
    }
    const result = draft.add(op);
    // FR-C6: a class added on a custom diagram becomes an element of it.
    if (result.errors.length === 0 && op.op === 'addClass' && this.scope?.kind === 'custom') {
      await new CustomDiagrams(ix).addElements(this.scope.diagramId, [`${op.module}.${op.name}`]);
      this.customDiagram = await this.loadCustom(this.scope);
      this.refresh();
    }
    return result;
  }

  /** QuickPick of project modules (+ «New module…» → addModule). */
  private async pickModule(): Promise<FQN | undefined> {
    const ix = this.analysis.indexer;
    const draft = this.analysis.draft;
    if (!ix || !draft) return undefined;
    const modules = [...ix.index.ir.elements.values()].filter((e) => e.kind === 'module' || (e.kind === 'package' && e.location.file.endsWith('.py')));
    const items = modules.map((m) => ({ label: m.kind === 'module' ? `${m.name}.py` : `${m.name}/__init__.py`, description: m.id, fqn: m.id })).sort((a, b) => a.description.localeCompare(b.description));
    const newItem = { label: `$(add) ${t('New module…')}`, description: '', fqn: '' };
    const picked = await vscode.window.showQuickPick([newItem, ...items], { title: t('Module for the new class'), matchOnDescription: true });
    if (!picked) return undefined;
    if (picked.fqn !== '') return picked.fqn;
    const packages = [...ix.index.ir.elements.values()].filter((e) => e.kind === 'package');
    const pkg = packages.length === 1 ? packages[0] : await vscode.window.showQuickPick(packages.map((p) => ({ label: p.id, pkg: p })), { title: t('Package of the new module') }).then((x) => x?.pkg);
    if (!pkg) return undefined;
    const name = await vscode.window.showInputBox({ title: t('New module'), prompt: t('Module name (without .py)'), validateInput: (v) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(v) ? undefined : t('Not a valid Python identifier')) });
    if (!name) return undefined;
    const res = draft.add({ op: 'addModule', id: `op-${Date.now().toString(36)}-m`, package: pkg.id, name });
    if (res.errors.length > 0) {
      void vscode.window.showErrorMessage(res.errors.join('\n'));
      return undefined;
    }
    return `${pkg.id}.${name}`;
  }

  postDraftState(): void {
    const d = this.analysis.draft;
    const count = d?.count ?? 0;
    const conflicts = d?.conflicts.length ?? 0;
    this.post({ type: 'draft/state', count, conflicts, canApply: count > 0 && conflicts === 0 });
  }

  /** FR-C6: «Save as diagram…» on a selection, or a new empty diagram. */
  async createDiagram(title: string): Promise<void> {
    const ix = this.analysis.indexer;
    if (!ix || title.trim() === '') return;
    const elements = this.scope?.kind === 'selection' ? this.scope.fqns : [];
    const id = await new CustomDiagrams(ix).create(title.trim(), elements);
    await this.navigate({ kind: 'custom', diagramId: id });
  }

  /** Adds elements to a custom diagram (`diagramId` "" → choose with a QuickPick). */
  async addToDiagram(diagramId: string, fqns: FQN[]): Promise<void> {
    const ix = this.analysis.indexer;
    if (!ix || fqns.length === 0) return;
    const diagrams = new CustomDiagrams(ix);
    const id = diagramId !== '' ? diagramId : await diagrams.pick();
    if (!id) return;
    await diagrams.addElements(id, fqns);
    if (this.scope?.kind === 'custom' && this.scope.diagramId === id) {
      this.customDiagram = await this.loadCustom(this.scope);
      this.refresh();
    } else {
      void vscode.window.showInformationMessage(t('Added to the diagram.'));
    }
  }

  /** Reloads the current custom diagram (renamed / deleted from the tree). */
  async onDiagramsChanged(): Promise<void> {
    if (this.scope?.kind !== 'custom') return;
    const ix = this.analysis.indexer;
    if (!ix?.currentManifest?.diagrams.some((d) => this.scope?.kind === 'custom' && d.id === this.scope.diagramId)) {
      await this.navigate(projectScope(this.ir));
      return;
    }
    this.customDiagram = await this.loadCustom(this.scope);
    this.cache.clear();
    if (this.panel && this.ready && this.model) {
      const model = this.buildModel(this.scope);
      this.model = model;
      this.post({ type: 'diagram/update', model });
    }
  }

  /** Messages implemented by later stages (export files, draft, notes, custom diagrams, compare). */
  protected handleExtra(msg: ToExtension): Promise<void> {
    log.info(`Webview message not handled: ${msg.type}`);
    return Promise.resolve();
  }

  private onReady(): void {
    if (!this.panel) return;
    const init: ToWebview = { type: 'init', protocol: PROTOCOL_VERSION, settings: toViewSettings(readSettings(), false), strings: webviewStrings(), locale: locale() };
    void this.panel.webview.postMessage(init);
    this.ready = true;
    const pending = this.queue;
    this.queue = [];
    for (const m of pending) void this.panel.webview.postMessage(m);
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    for (const w of waiters) w();
    this.postDraftState();
    void this.showCurrent();
  }

  /** Shows the current (or last / project) scope once the IR is available. */
  private async showCurrent(): Promise<void> {
    const seqAtStart = this.navSeq;
    const ix = this.analysis.indexer;
    if (ix) await ix.whenReady();
    if (!this.panel || !this.ready) return;
    // An explicit openElement / openScope is pending or has started: it decides what is shown.
    if (this.pendingOpen || this.navSeq !== seqAtStart) return;
    const ui = this.context.workspaceState.get<UiState>(UI_STATE_KEY);
    const scope = this.scope ?? ui?.lastScope ?? projectScope(this.ir);
    await this.navigate(scope, undefined, this.selected ?? undefined);
  }

  // ── models ───────────────────────────────────────────────────────────────

  private viewOptions(): ViewOptions {
    const s = readSettings();
    const l = localizer();
    return { showDunderMethods: s.showDunderMethods, showExternalBases: s.showExternalBases, showDependencies: s.showDependencies, plural: (n, f) => l.plural(n, f) };
  }

  private async loadCustom(scope: Scope): Promise<CustomDiagram | undefined> {
    if (scope.kind !== 'custom') return undefined;
    const ix = this.analysis.indexer;
    const entry = ix?.currentManifest?.diagrams.find((d) => d.id === scope.diagramId);
    if (!ix || !entry) return undefined;
    return ix.repoStorage.read(`.diagrams/${entry.file}`, 'diagram');
  }

  private buildModel(scope: Scope): DiagramModel {
    const opts = this.viewOptions();
    const optionsHash = `${opts.showDunderMethods}${opts.showExternalBases}${opts.showDependencies}`;
    const draft = this.analysis.draft;
    const key = { scopeKey: scopeKey(scope), irVersion: this.ir.version, draftVersion: draft?.version ?? 0, gitVersion: this.gitVersion, notesVersion: this.notesVersion, optionsHash };
    const build = (): DiagramModel => this.uml.buildModel(this.ir, scope, opts, {
      ...(this.customDiagram ? { customDiagram: this.withDraftClasses(this.customDiagram) } : {}),
      ...(draft && draft.count > 0 ? { overlay: draft.overlay() } : {}),
      ...this.extraBuildContext(),
    });
    const model = scope.kind === 'custom' || scope.kind === 'selection' ? build() : this.cache.get(key, build);
    return this.withNoteTooltips(model);
  }

  /** FR-D2: the tooltip of a node is the first line of its description + the first line of its note. */
  private withNoteTooltips(model: DiagramModel): DiagramModel {
    const notes = this.analysis.notes;
    if (!notes || !model.nodes.some((n) => n.hasNote)) return model;
    const first = (s: string | undefined): string | undefined => s?.split('\n').find((l) => l.trim() !== '')?.trim();
    return {
      ...model,
      nodes: model.nodes.map((n) => {
        if (!n.hasNote || n.fqn === undefined) return n;
        const note = first(notes.get(n.fqn));
        return note ? { ...n, tooltip: [n.tooltip, `📝 ${note}`].filter(Boolean).join('\n') } : n;
      }),
    };
  }

  /** Versions of git statuses / notes for the model cache key (stages 7–8). */
  protected gitVersion = 0;
  protected notesVersion = 0;

  /** Git marks and notes for models (stages 7–8). */
  protected extraBuildContext(): { git?: Map<FQN, GitMark>; notes?: ReadonlySet<FQN> } {
    const notes = this.analysis.notes;
    const git = this.analysis.git?.statusMarks();
    return { ...(notes ? { notes: notes.keys() } : {}), ...(git && git.size > 0 ? { git } : {}) };
  }

  /** FR-C6: classes added in the draft on a custom diagram are shown at once. */
  private withDraftClasses(d: CustomDiagram): CustomDiagram {
    return d;
  }

  /** Builds the model of a scope and sends `diagram/show` (FR-B1.3). */
  async navigate(requested: Scope, focus?: FQN, select?: FQN): Promise<void> {
    if (!isScope(requested)) return;
    // The latest requested navigation wins (requests may overlap while files are read).
    const seq = ++this.navSeq;
    const scope = normalizeScope(this.ir, requested, focus);
    const custom = await this.loadCustom(scope);
    if (seq !== this.navSeq) return;
    this.customDiagram = custom;
    const model = this.buildModel(scope);
    this.scope = scope;
    this.model = model;
    this.selected = focus ?? select ?? null;
    const positions: Positions = (await this.positions?.get(model.scopeKey)) ?? {};
    if (seq !== this.navSeq) return;
    this.post(focus !== undefined ? { type: 'diagram/show', model, positions, focus, resetViewport: true } : { type: 'diagram/show', model, positions, resetViewport: true });
    if (scope.kind !== 'selection') void this.context.workspaceState.update(UI_STATE_KEY, { ...(this.context.workspaceState.get<UiState>(UI_STATE_KEY) ?? {}), lastScope: scope } satisfies UiState);
    this.sendDetails();
    const waiters = this.showWaiters;
    this.showWaiters = [];
    for (const w of waiters) w(model);
  }

  /** FR-B4: rebuild the model when the change touches the scope; move up if the scope is gone. */
  private onIrChange(change: IRChange): void {
    if (!this.panel || !this.ready) return;
    const scope = this.scope;
    if (!scope || !this.model) {
      void this.showCurrent();
      return;
    }
    if (!scopeExists(this.ir, scope)) {
      const next = nearestExistingScope(this.ir, scope);
      if (scope.kind === 'class' || scope.kind === 'module' || scope.kind === 'package') {
        const name = scope.fqn.slice(scope.fqn.lastIndexOf('.') + 1);
        const message = scope.kind === 'class' ? t('Class {0} was deleted in the code', name) : scope.kind === 'module' ? t('Module {0} was deleted in the code', name) : t('Package {0} was deleted in the code', name);
        void vscode.window.showInformationMessage(message);
      }
      void this.navigate(next);
      return;
    }
    if (!isModelAffected(this.model, change)) return;
    this.refresh();
  }

  /** Event handlers must not fail silently (vscode.EventEmitter swallows errors): log them (FR-E9). */
  private safely(what: string, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      log.error(`[panel] ${what} failed`, err);
    }
  }

  /** Rebuilds the current model and sends `diagram/update` (camera kept). */
  private refresh(): void {
    if (!this.panel || !this.ready || !this.scope || !this.model) return;
    const model = this.buildModel(this.scope);
    this.model = model;
    this.post({ type: 'diagram/update', model });
    if (this.selected && !this.ir.elements.has(this.selected)) this.selected = null;
    this.sendDetails();
  }

  /** Notes for details (stage 7). */
  protected detailsContext(): { notes?: ReadonlyMap<FQN, string> } {
    const notes = this.analysis.notes;
    return notes ? { notes: notes.all() } : {};
  }

  private sendDetails(): void {
    const l = localizer();
    const target = this.selected ?? (this.scope && this.scope.kind !== 'custom' && this.scope.kind !== 'selection' && this.scope.fqn !== ROOT_FQN ? this.scope.fqn : undefined);
    // Elements added in the draft have details too (FR-C1.5): use the IR with the overlay.
    const draft = this.analysis.draft;
    const ir = draft && draft.count > 0 ? overlaidIr(this.ir, draft.overlay()) : this.ir;
    const details = target !== undefined ? buildDetails(ir, target, l, this.detailsContext()) : null;
    const mark = target !== undefined && this.analysis.draft && this.analysis.draft.count > 0 ? this.analysis.draft.overlay().marks.get(target) : undefined;
    if (details && mark) details.draft = mark;
    const git = target !== undefined ? this.analysis.git?.statusOf(target) : undefined;
    if (details && git) details.git = { mark: git.mark, ...(git.what ? { what: git.what } : {}), ...(git.removedChildren ? { removedChildren: git.removedChildren } : {}) };
    this.lastDetails = details;
    this.post({ type: 'details', details });
  }

  // ── export (FR-D1.1) and custom diagrams ─────────────────────────────────

  async exportMermaid(target: 'clipboard' | 'file' | undefined): Promise<void> {
    const model = this.model;
    if (!model) {
      void vscode.window.showInformationMessage(t('Project Mapper: open a diagram first.'));
      return;
    }
    const text = this.uml.toMermaid(model, { colorByStatus: false });
    let choice = target;
    if (!choice) {
      const items = [{ label: t('Copy to clipboard'), target: 'clipboard' as const }, { label: t('Save as…'), target: 'file' as const }];
      choice = (await vscode.window.showQuickPick(items, { title: t('Export to Mermaid') }))?.target;
      if (!choice) return;
    }
    if (choice === 'clipboard') {
      await vscode.env.clipboard.writeText(text);
      void vscode.window.showInformationMessage(t('Mermaid diagram copied to the clipboard.'));
      return;
    }
    const root = this.analysis.indexer?.rootFolder.uri;
    const uri = await vscode.window.showSaveDialog({
      defaultUri: root ? vscode.Uri.joinPath(root, `${safeFileName(model.title)}.md`) : undefined,
      filters: { [t('Markdown')]: ['md'], [t('Mermaid')]: ['mmd'] },
      title: t('Export to Mermaid'),
    });
    if (!uri) return;
    const contents = uri.path.endsWith('.mmd') ? text : toMermaidMarkdown(text);
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(contents));
    await this.announceSaved(uri);
  }

  /** `projectMapper.exportSvg` / `exportPng`: asks the webview to render (`export/render`). */
  requestExport(format: 'svg' | 'png'): void {
    if (!this.panel || !this.model) {
      void vscode.window.showInformationMessage(t('Project Mapper: open a diagram first.'));
      return;
    }
    this.panel.reveal(undefined, true);
    this.post({ type: 'export/render', requestId: `cmd-${Date.now()}`, format, lightTheme: readSettings().exportLightTheme });
  }

  /** FR-D1.4: `export/file` → save dialog → file → notification with "Open". */
  private async saveExport(format: 'svg' | 'png', dataBase64: string): Promise<void> {
    const root = this.analysis.indexer?.rootFolder.uri;
    const title = this.model?.title ?? 'diagram';
    const uri = await vscode.window.showSaveDialog({
      defaultUri: root ? vscode.Uri.joinPath(root, `${safeFileName(title)}.${format}`) : undefined,
      filters: format === 'svg' ? { SVG: ['svg'] } : { PNG: ['png'] },
      title: format === 'svg' ? t('Export to SVG') : t('Export to PNG'),
    });
    if (!uri) return;
    await vscode.workspace.fs.writeFile(uri, Buffer.from(dataBase64, 'base64'));
    await this.announceSaved(uri);
  }

  protected async announceSaved(uri: vscode.Uri): Promise<void> {
    const open = t('Open');
    const choice = await vscode.window.showInformationMessage(t('Saved {0}', vscode.workspace.asRelativePath(uri)), open);
    if (choice === open) await vscode.commands.executeCommand('vscode.open', uri);
  }

  private async removeFromCustomDiagram(diagramId: string, fqn: FQN): Promise<void> {
    const ix = this.analysis.indexer;
    const entry = ix?.currentManifest?.diagrams.find((d) => d.id === diagramId);
    if (!ix || !entry) return;
    const path = `.diagrams/${entry.file}`;
    const d = await ix.repoStorage.read(path, 'diagram');
    if (!d) return;
    await ix.repoStorage.write(path, 'diagram', { ...d, elements: d.elements.filter((e) => e !== fqn) });
    if (this.scope?.kind === 'custom' && this.scope.diagramId === diagramId) {
      this.customDiagram = await this.loadCustom(this.scope);
      this.refresh();
    }
  }

  /** Details last sent to the webview (integration tests). */
  lastDetails: ElementDetails | null = null;

  /** Last messages the webview logged (integration tests check layouts and errors). */
  readonly webviewLog: Array<{ level: 'info' | 'warn' | 'error'; message: string }> = [];

  private onWebviewLog(level: 'info' | 'warn' | 'error', message: string, stack?: string): void {
    this.webviewLog.push({ level, message });
    if (this.webviewLog.length > 200) this.webviewLog.shift();
    const text = `[webview] ${message}${stack ? `\n${stack}` : ''}`;
    if (level === 'error') {
      log.error(text);
      const showLog = t('Show Log');
      void vscode.window.showErrorMessage(t('Project Mapper: the diagram view reported an error.'), showLog).then((c) => {
        if (c === showLog) log.show();
      });
    } else if (level === 'warn') {
      log.warn(text);
    } else {
      log.info(text);
    }
  }

  dispose(): void {
    this.unsubscribeIndex?.();
    this.draftSubscription?.dispose();
    void this.positions?.flush();
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

export function safeFileName(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, '_').replace(/^\.+/, '') || 'diagram';
}

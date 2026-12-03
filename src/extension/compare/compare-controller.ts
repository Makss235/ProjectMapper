// FR-B6.5 — compare two revisions side by side: a separate Panel (`projectMapper.compare`) with
// the same webview bundle in `compare` mode. Models of both sides are built here; the webview lays
// out the union once and shows both sides on the same coordinates.
import * as vscode from 'vscode';
import { buildDetails } from '../../core/diagrams/details';
import { createDiagramTypes } from '../../core/diagrams/registry';
import { normalizeScope, projectScope, scopeExists } from '../../core/diagrams/uml-class/levels';
import { irDiff, marksForA, marksForB, summarize, type IrDiff } from '../../core/git/ir-diff';
import { sourceLanguage } from '../../core/languages/files';
import { SearchIndex } from '../../core/search/search-index';
import type { DiagramModel, Scope } from '../../shared/diagram-model';
import type { FQN, ProjectIR } from '../../shared/ir';
import { PROTOCOL_VERSION, type CompareSummary, type ToExtension, type ToWebview } from '../../shared/protocol';
import type { Analysis } from '../analysis';
import type { GitAdapter } from '../git/git-adapter';
import { locale, localizer, t, webviewStrings } from '../l10n';
import { log } from '../log';
import { buildHtml, localResourceRoots, panelIconPath } from '../panel/html';
import { parseToExtension } from '../panel/protocol-guards';
import { readSettings, toViewSettings } from '../settings';

export const COMPARE_VIEW_TYPE = 'projectMapper.compare';
export const WORKING_COPY = '';

interface Side {
  ref: string; // revision as given ('' = working copy)
  sha: string; // resolved commit ('' = working copy)
  label: string;
  ir: ProjectIR;
}

function emptyModel(scope: Scope, ir: Readonly<ProjectIR>, title: string): DiagramModel {
  return { diagramType: 'uml-class', scope, scopeKey: 'empty', level: scope.kind === 'package' ? 'package' : scope.kind === 'class' ? 'class' : 'module', title, breadcrumbs: [], nodes: [], edges: [], irVersion: ir.version, editable: false };
}

export class CompareController implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private ready = false;
  private a: Side | undefined;
  private b: Side | undefined;
  private diff: IrDiff = new Map();
  private summary: CompareSummary = { added: 0, removed: 0, modified: 0 };
  private scope: Scope | undefined;
  private search = new SearchIndex();
  private readonly disposables: vscode.Disposable[] = [];
  private shown: Array<(m: { left: DiagramModel; right: DiagramModel; summary: CompareSummary }) => void> = [];

  constructor(private readonly context: vscode.ExtensionContext, private readonly analysis: Analysis) {}

  /** Resolves with the next `compare/show` (integration tests). */
  nextShow(): Promise<{ left: DiagramModel; right: DiagramModel; summary: CompareSummary }> {
    return new Promise((resolve) => this.shown.push(resolve));
  }

  /** `projectMapper.git.compareRevisions`: two QuickPicks, then the compare Panel. */
  async pickAndCompare(): Promise<void> {
    const git = this.analysis.git;
    if (!git?.available) {
      void vscode.window.showInformationMessage(t('Project Mapper: the folder is not in a git repository.'));
      return;
    }
    const items = await this.revisionItems(git);
    const a = await vscode.window.showQuickPick([{ label: 'HEAD~1', description: t('previous commit'), ref: 'HEAD~1' }, ...items], { title: t('Revision A'), matchOnDescription: true });
    if (!a) return;
    const b = await vscode.window.showQuickPick([{ label: t('Working copy'), description: '', ref: WORKING_COPY }, ...items], { title: t('Revision B'), matchOnDescription: true });
    if (!b) return;
    await this.compare(a.ref, b.ref);
  }

  private async revisionItems(git: GitAdapter): Promise<Array<{ label: string; description: string; ref: string }>> {
    const commits = await git.log(100).catch(() => []);
    const refs = await git.refs().catch(() => []);
    const fmt = (d: Date | undefined): string => (d ? d.toLocaleDateString(locale()) : '');
    return [
      { label: 'HEAD', description: t('current commit'), ref: 'HEAD' },
      ...commits.map((c) => ({ label: `${c.hash.slice(0, 7)} ${c.message.split('\n')[0]}`, description: `${c.authorName ?? ''} · ${fmt(c.authorDate ?? c.commitDate)}`, ref: c.hash })),
      ...refs.filter((r) => r.name).map((r) => ({ label: r.name as string, description: Number(r.type) === 2 ? t('tag') : Number(r.type) === 1 ? t('remote branch') : t('branch'), ref: r.name as string })),
    ];
  }

  /** Opens the compare Panel for revisions `refA` and `refB` ('' = working copy). */
  async compare(refA: string, refB: string): Promise<void> {
    const git = this.analysis.git;
    const ix = this.analysis.indexer;
    if (!git?.available || !ix) return;
    const side = async (ref: string): Promise<Side> => {
      if (ref === WORKING_COPY) return { ref, sha: '', label: t('Working copy'), ir: ix.index.ir };
      const sha = await git.resolve(ref);
      return { ref, sha, label: /^[0-9a-f]{40}$/.test(ref) ? ref.slice(0, 7) : ref, ir: await git.irAt(sha) };
    };
    const [a, b] = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: t('Project Mapper: comparing revisions') }, () => Promise.all([side(refA), side(refB)]));
    this.a = a;
    this.b = b;
    this.diff = irDiff(a.ir, b.ir);
    this.summary = summarize(this.diff, b.ir, a.ir);
    this.search = new SearchIndex();
    this.search.rebuild(b.ir);
    this.scope = projectScope(b.ir);
    this.open(`${a.label} ↔ ${b.label}`);
    if (this.ready) this.showScope(this.scope);
  }

  private open(title: string): void {
    if (this.panel) {
      this.panel.title = title;
      this.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(COMPARE_VIEW_TYPE, title, vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: false, localResourceRoots: localResourceRoots(this.context.extensionUri) });
    this.panel = panel;
    this.ready = false;
    panel.iconPath = panelIconPath(this.context.extensionUri);
    panel.webview.html = buildHtml(panel.webview, this.context.extensionUri, { panel: 'compare', title, lang: locale() });
    this.disposables.push(
      panel.webview.onDidReceiveMessage((raw: unknown) => {
        const msg = parseToExtension(raw);
        if (!msg) {
          log.warn('Ignored invalid message from the compare webview', raw);
          return;
        }
        void this.handle(msg).catch((err: unknown) => log.error(`[compare] ${msg.type} failed`, err));
      }),
      panel.onDidDispose(() => {
        this.panel = undefined;
        this.ready = false;
      }),
    );
  }

  private post(m: ToWebview): void {
    if (this.panel && this.ready) void this.panel.webview.postMessage(m);
  }

  private async handle(msg: ToExtension): Promise<void> {
    switch (msg.type) {
      case 'ready':
        this.ready = true;
        void this.panel?.webview.postMessage({ type: 'init', protocol: PROTOCOL_VERSION, settings: { ...toViewSettings(readSettings(), true), semanticZoom: false }, strings: webviewStrings(), locale: locale() } satisfies ToWebview);
        if (this.scope) this.showScope(this.scope);
        return;
      case 'compare/navigate':
      case 'navigate':
        this.showScope(msg.scope);
        return;
      case 'select':
        this.sendDetails(msg.fqn);
        return;
      case 'search':
        this.post({ type: 'search/results', requestId: msg.requestId, hits: this.search.search(msg.query) });
        return;
      case 'openInEditor':
        await this.openDiff(msg.fqn);
        return;
      case 'log':
        if (msg.level === 'error') log.error(`[compare webview] ${msg.message}`, msg.stack ?? '');
        return;
      default:
        return;
    }
  }

  private showScope(requested: Scope): void {
    const a = this.a;
    const b = this.b;
    if (!a || !b) return;
    const inB = scopeExists(b.ir, requested);
    const scope = inB ? normalizeScope(b.ir, requested) : normalizeScope(a.ir, requested);
    this.scope = scope;
    const uml = createDiagramTypes(localizer()).get('uml-class');
    if (!uml) return;
    const s = readSettings();
    const l = localizer();
    const opts = { showDunderMethods: s.showDunderMethods, showExternalBases: s.showExternalBases, showDependencies: s.showDependencies, plural: (n: number, f: 'classes' | 'modules' | 'functions') => l.plural(n, f) };
    const build = (side: Side, marks: ReturnType<typeof marksForA>): DiagramModel => (scopeExists(side.ir, scope) ? uml.buildModel(side.ir, scope, opts, { git: marks }) : emptyModel(scope, side.ir, side.label));
    const left = { ...build(a, marksForA(this.diff)), editable: false };
    const right = { ...build(b, marksForB(this.diff)), editable: false };
    this.post({ type: 'compare/show', left, right, positions: {}, leftLabel: a.label, rightLabel: b.label, summary: this.summary });
    this.sendDetails(null);
    const waiters = this.shown;
    this.shown = [];
    for (const w of waiters) w({ left, right, summary: this.summary });
  }

  private sendDetails(fqn: FQN | null): void {
    const a = this.a;
    const b = this.b;
    if (!a || !b) return;
    const target = fqn ?? (this.scope && 'fqn' in this.scope && this.scope.fqn !== '' ? this.scope.fqn : undefined);
    if (target === undefined) {
      this.post({ type: 'details', details: null });
      return;
    }
    const l = localizer();
    const inB = b.ir.elements.has(target);
    const details = buildDetails(inB ? b.ir : a.ir, target, l);
    const d = this.diff.get(target);
    if (details && d) {
      details.git = { mark: d.mark, ...(d.what ? { what: d.what } : {}), ...(d.removedChildren ? { removedChildren: d.removedChildren } : {}) };
      const before = buildDetails(a.ir, target, l);
      if (d.what?.includes('signature') && before?.signature && details.signature && before.signature !== details.signature) {
        details.signature = `${before.signature}  ⟶  ${details.signature}`;
      }
    }
    this.post({ type: 'details', details });
  }

  /** FR-B6.5 «Открыть дифф файла»: `vscode.diff` between the two revisions of the element's file. */
  private async openDiff(fqn: FQN): Promise<void> {
    const git = this.analysis.git;
    const ix = this.analysis.indexer;
    const a = this.a;
    const b = this.b;
    if (!git || !ix || !a || !b) return;
    const el = b.ir.elements.get(fqn) ?? a.ir.elements.get(fqn);
    if (!el || !sourceLanguage(el.location.file)) return;
    const uri = ix.uriOf(el.location.file);
    const left = git.toGitUri(uri, a.sha);
    const right = b.sha === '' ? uri : git.toGitUri(uri, b.sha);
    await vscode.commands.executeCommand('vscode.diff', left, right, `${el.location.file} (${a.label} ↔ ${b.label})`);
  }

  dispose(): void {
    this.panel?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

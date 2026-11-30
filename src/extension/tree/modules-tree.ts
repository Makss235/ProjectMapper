// FR-B1.1 «Модули» (projectMapper.modules): package → (subpackage | module) → (class | function) →
// (field | method). Tree elements are FQN strings, so a refresh can target single nodes (T-2.2).
import * as vscode from 'vscode';
import type { ProjectIndex } from '../../core/ir/project-index';
import { elementLabel } from '../../core/search/search-index';
import { ROOT_FQN, type FQN, type ImplStatus, type IRChange, type IRElement } from '../../shared/ir';
import { t } from '../l10n';
import type { GitAdapter } from '../git/git-adapter';
import type { NotesStore } from '../notes/notes-store';

/** Tree ids of the «Notes without element» group and its children (FR-D2). */
export const ORPHANS_NODE = 'pm:orphans';
export const ORPHAN_PREFIX = 'orphan:';

export type ModulesNode = FQN;

/** Above this number of affected nodes the whole tree is refreshed. */
const MAX_TARGETED_REFRESH = 200;

const KIND_ORDER: Record<IRElement['kind'], number> = { package: 0, module: 1, field: 2, class: 3, interface: 3, function: 3, method: 3 };

export function iconId(el: IRElement): string {
  switch (el.kind) {
    case 'package': return 'symbol-package';
    case 'module': return 'symbol-file';
    case 'class': return 'symbol-class';
    case 'interface': return 'symbol-interface';
    case 'function': return 'symbol-function';
    case 'method': return 'symbol-method';
    case 'field': return el.modifiers.property ? 'symbol-property' : 'symbol-field';
  }
}

/** FR-B5.3: status color in the tree (`abstract` / `none` — no color). */
export function statusColor(status: ImplStatus, stubColor: 'orange' | 'red'): vscode.ThemeColor | undefined {
  switch (status) {
    case 'implemented': return new vscode.ThemeColor('charts.green');
    case 'partial': return new vscode.ThemeColor('charts.yellow');
    case 'stub': return new vscode.ThemeColor(stubColor === 'red' ? 'charts.red' : 'charts.orange');
    default: return undefined;
  }
}

export function contextValueOf(el: IRElement): string {
  switch (el.kind) {
    case 'package': return 'pm.package';
    case 'module': return 'pm.module';
    case 'class': case 'interface': return 'pm.class';
    case 'function': return 'pm.function';
    case 'method': return 'pm.method';
    case 'field': return 'pm.field';
  }
}

/**
 * FR-B1.1 order: packages, then modules (by name); inside a module / class — by position in the
 * file, fields before methods. Own elements of a package (`__init__.py`) follow its modules.
 */
export function sortChildren(parent: IRElement | undefined, children: IRElement[]): IRElement[] {
  const inFile = (el: IRElement): boolean => parent !== undefined && el.location.file === parent.location.file && (parent.kind !== 'package' || parent.location.file.endsWith('.py'));
  return [...children].sort((a, b) => {
    const ka = inFile(a) ? 10 + KIND_ORDER[a.kind] : KIND_ORDER[a.kind];
    const kb = inFile(b) ? 10 + KIND_ORDER[b.kind] : KIND_ORDER[b.kind];
    if (ka !== kb) return ka - kb;
    if (inFile(a) && inFile(b)) return a.location.range.startLine - b.location.range.startLine || a.location.range.startCol - b.location.range.startCol;
    return a.name.localeCompare(b.name);
  });
}

function firstLine(s: string | undefined): string | undefined {
  const line = s?.split('\n').find((l) => l.trim() !== '');
  return line?.trim();
}

export class ModulesTreeProvider implements vscode.TreeDataProvider<ModulesNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<ModulesNode | ModulesNode[] | undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private index: ProjectIndex | undefined;
  private unsubscribe: (() => void) | undefined;
  private notes: NotesStore | undefined;
  private notesSubscription: vscode.Disposable | undefined;
  private git: GitAdapter | undefined;
  private gitSubscription: vscode.Disposable | undefined;

  constructor(private readonly options: () => { stubColor: 'orange' | 'red' }) {}

  /** Attaches the provider to an index (or detaches with undefined) and refreshes the whole tree. */
  setIndex(index: ProjectIndex | undefined): void {
    this.unsubscribe?.();
    this.index = index;
    this.unsubscribe = index?.onDidChange((c) => this.onChange(c));
    this.emitter.fire(undefined);
  }

  setNotes(notes: NotesStore | undefined): void {
    this.notesSubscription?.dispose();
    this.notes = notes;
    let lastOrphans = '';
    this.notesSubscription = notes?.onDidChange(() => {
      const key = notes.orphans().map((o) => o.fqn).join('|');
      if (key !== lastOrphans) {
        lastOrphans = key;
        this.emitter.fire(undefined);
      }
    });
  }

  /** FR-B6.4: A / M letters of elements changed since HEAD. */
  setGit(git: GitAdapter | undefined): void {
    this.gitSubscription?.dispose();
    this.git = git;
    this.gitSubscription = git?.onDidChange(() => this.emitter.fire(undefined));
  }

  refreshAll(): void {
    this.emitter.fire(undefined);
  }

  /** T-2.2: refresh the nearest existing ancestors of changed elements, not the whole tree. */
  private onChange(c: IRChange): void {
    const index = this.index;
    if (!index) return;
    const targets = new Set<ModulesNode>();
    let root = false;
    const nearestExisting = (fqn: FQN): FQN | undefined => {
      let cur: FQN | undefined = fqn;
      while (cur !== undefined && cur !== '') {
        if (index.get(cur)) return cur;
        const i: number = cur.lastIndexOf('.');
        cur = i < 0 ? undefined : cur.slice(0, i);
      }
      return undefined;
    };
    const addParentOf = (fqn: FQN): void => {
      const el = index.get(fqn);
      const parent = el ? el.parent : nearestExisting(fqn.slice(0, Math.max(0, fqn.lastIndexOf('.'))));
      if (parent === undefined) root = true;
      else targets.add(parent);
    };
    for (const fqn of c.added) addParentOf(fqn);
    for (const fqn of c.removed) addParentOf(fqn);
    for (const fqn of c.changed) targets.add(fqn);
    if (root || targets.size > MAX_TARGETED_REFRESH) {
      this.emitter.fire(undefined);
      return;
    }
    // Children of a refreshed node are re-read anyway: drop descendants of other targets.
    const list = [...targets].filter((fqn) => {
      for (let p = index.get(fqn)?.parent; p !== undefined; p = index.get(p)?.parent) if (targets.has(p)) return false;
      return true;
    });
    if (list.length > 0) this.emitter.fire(list);
  }

  getTreeItem(fqn: ModulesNode): vscode.TreeItem {
    if (fqn === ORPHANS_NODE) {
      const n = this.notes?.orphans().length ?? 0;
      const item = new vscode.TreeItem(t('Notes without element ({0})', n), vscode.TreeItemCollapsibleState.Collapsed);
      item.id = ORPHANS_NODE;
      item.iconPath = new vscode.ThemeIcon('note');
      return item;
    }
    if (fqn.startsWith(ORPHAN_PREFIX)) {
      const key = fqn.slice(ORPHAN_PREFIX.length);
      const item = new vscode.TreeItem(key, vscode.TreeItemCollapsibleState.None);
      item.id = fqn;
      item.iconPath = new vscode.ThemeIcon('note');
      item.contextValue = 'pm.orphanNote';
      item.tooltip = this.notes?.get(key);
      return item;
    }
    const el = this.index?.get(fqn);
    if (!el) return new vscode.TreeItem(fqn);
    const hasChildren = (this.index?.ir.children.get(fqn)?.length ?? 0) > 0;
    const item = new vscode.TreeItem(elementLabel(el), hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None);
    item.id = fqn;
    const parts: string[] = [];
    if ((el.kind === 'package' || el.kind === 'module' || el.kind === 'class' || el.kind === 'interface') && el.progress && el.progress.total > 0) {
      parts.push(`${el.progress.implemented}/${el.progress.total}`);
    }
    const git = this.git?.statusOf(fqn);
    if (git && git.mark !== 'removed') parts.push(git.mark === 'added' ? 'A' : 'M');
    if (parts.length > 0) item.description = parts.join('  ');
    const desc = firstLine(el.description);
    const tooltip = new vscode.MarkdownString();
    tooltip.appendCodeblock(fqn, 'text');
    if (desc) tooltip.appendText(desc);
    if (el.hasSyntaxError) tooltip.appendMarkdown(`\n\n$(warning) ${t('Syntax error: the last successfully parsed version is shown')}`);
    tooltip.supportThemeIcons = true;
    item.tooltip = tooltip;
    item.iconPath = new vscode.ThemeIcon(el.hasSyntaxError ? 'warning' : iconId(el), statusColor(el.status, this.options().stubColor));
    item.contextValue = contextValueOf(el);
    item.command = { command: 'projectMapper.openInPanel', title: t('Open in Panel'), arguments: [fqn] };
    return item;
  }

  getChildren(fqn?: ModulesNode): ModulesNode[] {
    const index = this.index;
    if (!index) return [];
    if (fqn === ORPHANS_NODE) return (this.notes?.orphans() ?? []).map((o) => `${ORPHAN_PREFIX}${o.fqn}`);
    if (fqn?.startsWith(ORPHAN_PREFIX)) return [];
    const parent = fqn === undefined ? undefined : index.get(fqn);
    const kids = sortChildren(parent, index.childrenOf(fqn ?? ROOT_FQN)).map((e) => e.id);
    if (fqn === undefined && (this.notes?.orphans().length ?? 0) > 0) kids.push(ORPHANS_NODE);
    return kids;
  }

  getParent(fqn: ModulesNode): ModulesNode | undefined {
    if (fqn.startsWith(ORPHAN_PREFIX)) return ORPHANS_NODE;
    return this.index?.get(fqn)?.parent;
  }

  dispose(): void {
    this.unsubscribe?.();
    this.notesSubscription?.dispose();
    this.gitSubscription?.dispose();
    this.emitter.dispose();
  }
}

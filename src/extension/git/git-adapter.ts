// FR-B6 — git: repository via the `vscode.git` API (HEAD changes, refs, log, toGitUri), IR of a
// revision without checkout (ls-tree + cat-file --batch, cached in `git-ir/<sha>.json`), statuses
// of elements relative to HEAD (debounce 500 ms).
import * as vscode from 'vscode';
import { irDiff, type ElementDiff, type IrDiff } from '../../core/git/ir-diff';
import { createProjectIndex } from '../../core/ir/project-index';
import type { FileIR } from '../../core/languages/adapter';
import { sourceLanguage } from '../../core/languages/files';
import type { GitMark } from '../../shared/diagram-model';
import type { FQN, ProjectIR } from '../../shared/ir';
import { setContextKey } from '../context-keys';
import type { Indexer } from '../indexer';
import { localizer } from '../l10n';
import { log } from '../log';
import { readSettings } from '../settings';
import { catFileBatch, gitTopLevel, lsTree, revParse } from './git-cli';
import type { API, Commit, GitExtension, Ref, Repository } from './git';

const STATUS_DEBOUNCE_MS = 500;
const GIT_IR_FORMAT = 2;

export interface RevisionInfo {
  sha: string;
  label: string;
}

export class GitAdapter implements vscode.Disposable {
  private api: API | undefined;
  private repo: Repository | undefined;
  private top: string | undefined;
  /** Path of the workspace root relative to the repository root ("" if they are the same). */
  private prefix = '';
  private readonly disposables: vscode.Disposable[] = [];
  private readonly irCache = new Map<string, Promise<ProjectIR>>();
  private headSha: string | undefined;
  private statusTimer: ReturnType<typeof setTimeout> | undefined;
  private diff: IrDiff = new Map();
  private marks = new Map<FQN, GitMark>();
  private versionCounter = 0;
  private readonly emitter = new vscode.EventEmitter<void>();
  /** Fires when statuses relative to HEAD change. */
  readonly onDidChange = this.emitter.event;
  private unsubscribeIndex: (() => void) | undefined;

  constructor(private readonly ix: Indexer) {}

  get available(): boolean {
    return this.repo !== undefined && this.top !== undefined;
  }

  get version(): number {
    return this.versionCounter;
  }

  /** Marks of the current IR relative to HEAD (empty when disabled or unavailable). */
  statusMarks(): Map<FQN, GitMark> {
    return readSettings().gitShowStatus ? this.marks : new Map<FQN, GitMark>();
  }

  statusOf(fqn: FQN): ElementDiff | undefined {
    return readSettings().gitShowStatus ? this.diff.get(fqn) : undefined;
  }

  async start(): Promise<void> {
    try {
      const ext = vscode.extensions.getExtension<GitExtension>('vscode.git');
      if (!ext) throw new Error('vscode.git is not available');
      const exports = ext.isActive ? ext.exports : await ext.activate();
      if (!exports.enabled) throw new Error('git is disabled');
      this.api = exports.getAPI(1);
      // Not in a repository (or git is not installed) → this throws and git features stay hidden.
      this.top = (await gitTopLevel(this.ix.rootFolder.uri.fsPath)).replace(/\\/g, '/');
      this.repo = this.api.getRepository(this.ix.rootFolder.uri) ?? undefined;
      if (!this.repo) {
        // The repository may be opened a bit later by the git extension.
        await new Promise<void>((resolve) => {
          const sub = this.api?.onDidOpenRepository(() => {
            this.repo = this.api?.getRepository(this.ix.rootFolder.uri) ?? undefined;
            if (this.repo) {
              sub?.dispose();
              resolve();
            }
          });
          setTimeout(() => {
            sub?.dispose();
            resolve();
          }, 2000);
        });
      }
      // A repository in a parent folder is not opened automatically by VS Code
      // (`git.openRepositoryInParentFolders`): open it explicitly.
      this.repo ??= (await this.api.openRepository(vscode.Uri.file(this.top))) ?? this.api.getRepository(this.ix.rootFolder.uri) ?? undefined;
      if (!this.repo) throw new Error('the git extension cannot open the repository');
      const root = this.ix.rootFolder.uri.fsPath.replace(/\\/g, '/');
      const rel = root.toLowerCase().startsWith(this.top.toLowerCase()) ? root.slice(this.top.length).replace(/^\/+/, '') : '';
      this.prefix = rel;
      setContextKey('projectMapper.gitAvailable', true);
      this.disposables.push(this.repo.state.onDidChange(() => this.onRepoChange()));
      this.unsubscribeIndex = this.ix.index.onDidChange(() => this.scheduleStatus());
      this.disposables.push(vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('projectMapper.git.showStatus')) {
          this.versionCounter++;
          this.emitter.fire();
        }
      }));
      this.headSha = this.repo.state.HEAD?.commit;
      this.scheduleStatus(0);
    } catch (err) {
      log.info(`git integration is off: ${err instanceof Error ? err.message : String(err)}`);
      setContextKey('projectMapper.gitAvailable', false);
    }
  }

  private onRepoChange(): void {
    const sha = this.repo?.state.HEAD?.commit;
    if (sha !== this.headSha) {
      this.headSha = sha;
      this.scheduleStatus(0);
    }
  }

  private scheduleStatus(delay = STATUS_DEBOUNCE_MS): void {
    if (this.statusTimer) clearTimeout(this.statusTimer);
    this.statusTimer = setTimeout(() => void this.updateStatus(), delay);
  }

  private async updateStatus(): Promise<void> {
    if (!this.available) return;
    try {
      const head = this.headSha ?? (await revParse(this.ix.rootFolder.uri.fsPath, 'HEAD'));
      const headIr = await this.irAt(head);
      this.diff = irDiff(headIr, this.ix.index.ir);
      this.marks = new Map([...this.diff].filter(([, d]) => d.mark !== 'removed').map(([fqn, d]) => [fqn, d.mark]));
      this.versionCounter++;
      this.emitter.fire();
    } catch (err) {
      log.warn('cannot compute git statuses', err);
    }
  }

  /** Workspace-relative path of a repository path, or undefined if outside the workspace root. */
  private toWorkspacePath(repoPath: string): string | undefined {
    if (this.prefix === '') return repoPath;
    return repoPath.startsWith(`${this.prefix}/`) ? repoPath.slice(this.prefix.length + 1) : undefined;
  }

  /** FR-B6.2: IR of a commit (cached forever by SHA). */
  irAt(sha: string): Promise<ProjectIR> {
    let p = this.irCache.get(sha);
    if (!p) {
      p = this.buildIr(sha);
      this.irCache.set(sha, p);
      p.catch(() => this.irCache.delete(sha));
    }
    return p;
  }

  private async buildIr(sha: string): Promise<ProjectIR> {
    const cacheFile = `git-ir/${sha}.json`;
    const ctx = this.ix.index.parseContext;
    const index = createProjectIndex(this.ix.adapter, ctx, localizer());
    const cached = await this.ix.storage.readJson<{ format: number; sourceRoots: string[]; index: string }>(cacheFile);
    if (cached && cached.format === GIT_IR_FORMAT && JSON.stringify(cached.sourceRoots) === JSON.stringify(ctx.sourceRoots)) {
      try {
        index.deserialize(cached.index);
        return index.ir;
      } catch {
        // rebuild below
      }
    }
    const cwd = this.top ?? this.ix.rootFolder.uri.fsPath;
    const repoPaths = (await lsTree(cwd, sha)).filter((p) => sourceLanguage(p) !== undefined);
    const wanted = repoPaths
      .map((p) => ({ repo: p, ws: this.toWorkspacePath(p) }))
      .filter((x): x is { repo: string; ws: string } => x.ws !== undefined && this.ix.exclusionReason(x.ws) === undefined);
    const texts = await catFileBatch(cwd, sha, wanted.map((w) => w.repo));
    const files = new Map<string, FileIR>();
    for (const w of wanted) {
      const text = texts.get(w.repo);
      if (text === undefined) continue;
      try {
        files.set(w.ws, this.ix.adapter.parseFile(w.ws, text, ctx));
      } catch (err) {
        log.warn(`cannot parse ${w.ws} at ${sha}`, err);
      }
    }
    index.setFiles(files);
    void this.ix.storage.writeJson(cacheFile, { format: GIT_IR_FORMAT, sourceRoots: ctx.sourceRoots, index: index.serialize() }).catch(() => undefined);
    return index.ir;
  }

  async resolve(rev: string): Promise<string> {
    return revParse(this.ix.rootFolder.uri.fsPath, rev);
  }

  async log(max = 100): Promise<Commit[]> {
    return this.repo ? this.repo.log({ maxEntries: max }) : [];
  }

  async refs(): Promise<Ref[]> {
    return this.repo ? this.repo.getRefs({}) : [];
  }

  toGitUri(uri: vscode.Uri, ref: string): vscode.Uri {
    return this.api ? this.api.toGitUri(uri, ref) : uri;
  }

  dispose(): void {
    if (this.statusTimer) clearTimeout(this.statusTimer);
    this.unsubscribeIndex?.();
    for (const d of this.disposables) d.dispose();
    this.emitter.dispose();
  }
}

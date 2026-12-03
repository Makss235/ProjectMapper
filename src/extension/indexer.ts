// FR-A1.10 — keeps the ProjectIndex in sync with the workspace: full scan with progress (batches of
// 50), IR cache (`ir-cache.json`), save / watcher updates, settings and manifest changes, reindex.
import * as vscode from 'vscode';
import { createProjectIndex, deserializeIndexedFile, serializeIndexedFile, type IndexedFile, type ProjectIndexImpl } from '../core/ir/project-index';
import type { SerializedIndexedFile } from '../core/ir/project-index';
import type { FileIR, ParseContext } from '../core/languages/adapter';
import { SOURCE_GLOB, sourceLanguage } from '../core/languages/files';
import { WorkspaceAdapter } from '../core/languages/workspace';
import { PYTHON_TEST_GLOBS } from '../core/languages/python/defaults';
import { createParseContext, detectSourceRoots } from '../core/languages/python/modules';
import { createGlobSet, type GlobSet } from '../core/util/glob';
import type { IrCacheFile, Manifest } from '../shared/storage';
import { setContextKey } from './context-keys';
import { localizer, t } from './l10n';
import { errorMessage, log } from './log';
import { readSettings } from './settings';
import { MANIFEST_PATH, RepoStorage } from './storage/repo-storage';
import { decodeText } from './storage/storage-fs';
import { createVscodeFs } from './storage/vscode-fs';
import { IR_CACHE_FILE, IR_CACHE_FORMAT, WorkspaceStorage } from './storage/workspace-storage';
import { relativeUriPath } from './uri-path';
import { SourceFileWatcher, type FileEventBatch } from './watcher';

export const PARSE_BATCH = 50;
/** NFR-01: yield to the extension host at least every 50 ms while parsing. */
export const PARSE_SLICE_MS = 50;
export const CACHE_WRITE_DEBOUNCE_MS = 5000;

interface FileStat {
  mtime: number;
  size: number;
}

interface AnalysisConfig {
  sourceRoots: string[];
  excluded: GlobSet;
  /** Patterns for `findFiles` (exclusions + test patterns + files.exclude). */
  excludePatterns: string[];
}

const yieldToHost = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));


function sameList(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return !!a && a.length === b.length && a.every((x, i) => x === b[i]);
}

/** `files.exclude` patterns that are enabled with `true` (when-clauses are ignored). */
function filesExclude(scope: vscode.Uri): string[] {
  const v = vscode.workspace.getConfiguration('files', scope).get<Record<string, unknown>>('exclude') ?? {};
  return Object.entries(v).filter(([, on]) => on === true).map(([p]) => p);
}

export class Indexer implements vscode.Disposable {
  readonly index: ProjectIndexImpl;
  private readonly workspaceAdapter = new WorkspaceAdapter(localizer());
  private readonly workspaceStorage: WorkspaceStorage;
  private readonly repo: RepoStorage;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly stats = new Map<string, FileStat>();
  private config: AnalysisConfig | undefined;
  private manifest: Manifest | undefined;
  private chain: Promise<void> = Promise.resolve();
  private readyResolve!: () => void;
  private readonly readyPromise = new Promise<void>((r) => (this.readyResolve = r));
  private cacheTimer: ReturnType<typeof setTimeout> | undefined;
  private cacheDirty = false;
  private disposed = false;
  private readonly manifestEmitter = new vscode.EventEmitter<Manifest | undefined>();
  /** Fires after `.diagrams/manifest.json` was (re)read. */
  readonly onDidChangeManifest = this.manifestEmitter.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly root: vscode.WorkspaceFolder,
    storageUri: vscode.Uri,
    private readonly extensionVersion: string,
  ) {
    this.workspaceStorage = new WorkspaceStorage(createVscodeFs(storageUri), (m, err) => log.warn(m, err));
    this.repo = new RepoStorage(createVscodeFs(root.uri), (f) => {
      log.warn(`${f.path} is invalid and is ignored: ${f.errors.join('; ')}`);
      void vscode.window.showWarningMessage(t('Project Mapper: {0} is invalid and is ignored. See the log for details.', f.path));
    });
    this.index = createProjectIndex(this.workspaceAdapter, createParseContext(['.']), localizer());
    this.index.onDidChange(() => this.scheduleCacheWrite());
  }

  get currentManifest(): Manifest | undefined {
    return this.manifest;
  }

  /** Re-reads `.diagrams/manifest.json` (after the extension wrote it). */
  async reloadManifest(): Promise<void> {
    this.setManifest(await this.repo.readManifest());
  }

  get adapter(): WorkspaceAdapter {
    return this.workspaceAdapter;
  }

  /** Re-parses files from their current document text right away (after applying a draft). */
  reparse(paths: readonly string[]): Promise<void> {
    return this.enqueue('reparse', async () => {
      const files: FileIR[] = [];
      const removed: string[] = [];
      for (const path of paths) {
        const uri = this.uriOf(path);
        const text = await vscode.workspace.openTextDocument(uri).then((d) => d.getText(), () => undefined);
        if (text === undefined) {
          removed.push(path);
          continue;
        }
        if (!this.inScope(path)) continue;
        const f = this.parseSafe(path, text, this.index.parseContext);
        if (f) files.push(f);
        const st = await vscode.workspace.fs.stat(uri).then((s) => ({ mtime: s.mtime, size: s.size }), () => undefined);
        if (st) this.stats.set(path, st);
      }
      if (files.length > 0 || removed.length > 0) this.index.updateFiles(files, removed);
    });
  }

  get repoStorage(): RepoStorage {
    return this.repo;
  }

  get storage(): WorkspaceStorage {
    return this.workspaceStorage;
  }

  /** Workspace folder being analysed. */
  get rootFolder(): vscode.WorkspaceFolder {
    return this.root;
  }

  /** Workspace-relative path ("/" separator) of a URI inside the analysed folder. */
  relativePath(uri: vscode.Uri): string | undefined {
    return this.relPath(uri);
  }

  /** URI of a workspace-relative path. */
  uriOf(path: string): vscode.Uri {
    return path === '.' || path === '' ? this.root.uri : vscode.Uri.joinPath(this.root.uri, ...path.split('/'));
  }

  /** Why a workspace-relative file is not analysed (undefined if it is). */
  exclusionReason(path: string): 'unsupported' | 'excluded' | undefined {
    if (!sourceLanguage(path)) return 'unsupported';
    if (this.config?.excluded.matches(path)) return 'excluded';
    return undefined;
  }

  /** Resolves once the first IR (from the cache or the first scan) is available. */
  whenReady(): Promise<void> {
    return this.readyPromise;
  }

  /** Resolves when all queued work (scans, updates) is done. */
  async whenIdle(): Promise<void> {
    let last: Promise<void>;
    do {
      last = this.chain;
      await last;
    } while (last !== this.chain);
  }

  /** Starts watching and runs the initial load. `dropCache`: ignore and delete `ir-cache.json`. */
  start(opts: { dropCache?: boolean } = {}): Promise<void> {
    this.disposables.push(
      new SourceFileWatcher((batch) => void this.enqueue('watcher', () => this.applyEvents(batch))),
      vscode.workspace.onDidSaveTextDocument((doc) => void this.enqueue('save', () => this.onSaved(doc))),
      vscode.workspace.onDidChangeConfiguration((e) => {
        const keys = ['projectMapper.sourceRoots', 'projectMapper.exclude', 'projectMapper.includeTests', 'files.exclude'];
        if (keys.some((k) => e.affectsConfiguration(k, this.root.uri))) void this.enqueue('settings', () => this.sync({ reason: 'settings changed' }));
      }),
    );
    const manifestWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(this.root, MANIFEST_PATH));
    const onManifest = (): void => void this.enqueue('manifest', () => this.sync({ reason: 'manifest changed', rereadManifest: true }));
    this.disposables.push(manifestWatcher, manifestWatcher.onDidCreate(onManifest), manifestWatcher.onDidChange(onManifest), manifestWatcher.onDidDelete(onManifest));
    return this.enqueue('start', () => this.initialLoad(!!opts.dropCache));
  }

  /** `projectMapper.reindex`: drop the cache and re-parse everything. */
  reindex(): Promise<void> {
    return this.enqueue('reindex', async () => {
      await this.workspaceStorage.delete(IR_CACHE_FILE);
      await this.sync({ reason: 'reindex', force: true, rereadManifest: true, progress: 'notification' });
    });
  }

  private enqueue(name: string, op: () => Promise<void>): Promise<void> {
    const run = this.chain.then(async () => {
      if (this.disposed) return;
      try {
        await op();
      } catch (err) {
        log.error(`[indexer:${name}] failed`, err);
        void vscode.window.showErrorMessage(t('Project Mapper: code analysis failed: {0}', errorMessage(err)), t('Show Log')).then((c) => {
          if (c) log.show();
        });
      }
    });
    this.chain = run;
    return run;
  }

  // ── full scan ────────────────────────────────────────────────────────────

  private async initialLoad(dropCache: boolean): Promise<void> {
    const started = Date.now();
    await this.workspaceAdapter.init(vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'wasm').fsPath);
    if (this.disposed) { this.workspaceAdapter.dispose(); return; }
    this.setManifest(await this.repo.readManifest());
    if (dropCache) await this.workspaceStorage.delete(IR_CACHE_FILE);
    const cache = dropCache ? undefined : await this.workspaceStorage.readIrCache(this.extensionVersion);
    if (cache?.sourceRoots) {
      try {
        this.restoreCache(cache);
        this.markReady(this.index.ir.elements.size === 0);
        log.info(`IR restored from cache: ${Object.keys(cache.files).length} files in ${Date.now() - started} ms`);
      } catch (err) {
        log.warn('IR cache is unusable, re-indexing', err);
        this.stats.clear();
      }
    }
    await this.sync({ reason: 'activation', progress: cache ? 'window' : 'notification' });
  }

  private restoreCache(cache: IrCacheFile): void {
    const entries = new Map<string, IndexedFile>();
    for (const [path, e] of Object.entries(cache.files)) {
      const s: SerializedIndexedFile = { fileIR: e.fileIR as SerializedIndexedFile['fileIR'] };
      if (e.syntaxErrors) s.syntaxErrors = e.syntaxErrors;
      entries.set(path, deserializeIndexedFile(s));
      this.stats.set(path, { mtime: e.mtime, size: e.size });
    }
    this.index.setParseContext(createParseContext(cache.sourceRoots ?? ['.']));
    this.index.restore(entries);
  }

  private computeConfig(paths: readonly string[] | undefined): AnalysisConfig {
    const s = readSettings(this.root.uri);
    const excludePatterns = [...s.exclude, ...(this.manifest?.exclude ?? []), ...filesExclude(this.root.uri), ...(s.includeTests ? [] : PYTHON_TEST_GLOBS)];
    const sourceRoots = detectSourceRoots(paths ?? [], { setting: s.sourceRoots, manifest: this.manifest?.sourceRoots });
    return { sourceRoots, excluded: createGlobSet(excludePatterns), excludePatterns };
  }

  private relPath(uri: vscode.Uri): string | undefined {
    return relativeUriPath(this.root.uri, uri, process.platform === 'win32');
  }

  private async findSourceFiles(excludePatterns: readonly string[]): Promise<Map<string, vscode.Uri>> {
    const simple = excludePatterns.filter((p) => !/[{}]/.test(p));
    const exclude = simple.length > 0 ? `{${simple.join(',')}}` : null;
    const uris = await vscode.workspace.findFiles(new vscode.RelativePattern(this.root, SOURCE_GLOB), exclude);
    const out = new Map<string, vscode.Uri>();
    for (const u of uris) {
      const p = this.relPath(u);
      if (p !== undefined) out.set(p, u);
    }
    return out;
  }

  /**
   * Brings the index in line with the files on disk. Re-parses files whose mtime/size changed (all
   * files when `force` or when the source roots changed).
   */
  private async sync(opts: { reason: string; force?: boolean; rereadManifest?: boolean; progress?: 'window' | 'notification' }): Promise<void> {
    const started = Date.now();
    if (opts.rereadManifest) this.setManifest(await this.repo.readManifest());
    const pre = this.computeConfig(undefined);
    const found = await this.findSourceFiles(pre.excludePatterns);
    const config = this.computeConfig([...found.keys()]);
    for (const p of [...found.keys()]) if (config.excluded.matches(p)) found.delete(p);
    const rootsChanged = !sameList(this.index.parseContext.sourceRoots, config.sourceRoots) || this.config === undefined && this.index.ir.elements.size === 0;
    const full = !!opts.force || rootsChanged;
    this.config = config;
    const ctx = createParseContext(config.sourceRoots);

    const toParse: Array<[string, vscode.Uri]> = [];
    const newStats = new Map<string, FileStat>();
    for (const [path, uri] of found) {
      const st = await vscode.workspace.fs.stat(uri).then((s) => ({ mtime: s.mtime, size: s.size }), () => undefined);
      if (!st) continue;
      newStats.set(path, st);
      const old = this.stats.get(path);
      if (full || !old || old.mtime !== st.mtime || old.size !== st.size || !this.index.entries().has(path)) toParse.push([path, uri]);
    }
    const removed = [...this.index.entries().keys()].filter((p) => !found.has(p));

    const parsed = await this.parseWithProgress(toParse, ctx, opts.progress ?? (toParse.length > PARSE_BATCH ? 'window' : undefined));
    this.stats.clear();
    for (const [p, s] of newStats) this.stats.set(p, s);

    if (full) {
      this.index.setParseContext(ctx);
      this.index.setFiles(parsed);
    } else if (parsed.size > 0 || removed.length > 0) {
      this.index.updateFiles([...parsed.values()], removed);
    }
    this.markReady(found.size === 0);
    log.info(`IR synced (${opts.reason}): ${found.size} files, ${parsed.size} parsed, ${removed.length} removed, roots [${config.sourceRoots.join(', ')}], ${this.index.ir.elements.size} elements, ${Date.now() - started} ms`);
  }

  private async parseWithProgress(files: Array<[string, vscode.Uri]>, ctx: ParseContext, progress: 'window' | 'notification' | undefined): Promise<Map<string, FileIR>> {
    const out = new Map<string, FileIR>();
    if (files.length === 0) return out;
    const run = async (report?: (done: number) => void): Promise<void> => {
      for (let i = 0; i < files.length; i += PARSE_BATCH) {
        const batch = files.slice(i, i + PARSE_BATCH);
        const texts = await Promise.all(batch.map(([, uri]) => vscode.workspace.fs.readFile(uri).then(decodeText, (err: unknown) => {
          log.warn(`cannot read ${uri.fsPath}`, err);
          return undefined;
        })));
        let sliceStart = Date.now();
        for (let j = 0; j < batch.length; j++) {
          const text = texts[j];
          if (text === undefined) continue;
          const f = this.parseSafe(batch[j][0], text, ctx);
          if (f) out.set(batch[j][0], f);
          if (Date.now() - sliceStart > PARSE_SLICE_MS) {
            await yieldToHost();
            sliceStart = Date.now();
          }
        }
        report?.(Math.min(i + PARSE_BATCH, files.length));
        await yieldToHost();
      }
    };
    if (!progress) {
      await run();
      return out;
    }
    const location = progress === 'notification' ? vscode.ProgressLocation.Notification : vscode.ProgressLocation.Window;
    await vscode.window.withProgress({ location, title: t('Project Mapper: analyzing code') }, async (p) => {
      let last = 0;
      await run((done) => {
        const increment = ((done - last) / files.length) * 100;
        last = done;
        p.report({ increment, message: t('{0} / {1} files', done, files.length) });
      });
    });
    return out;
  }

  /** NFR-09: an error in one file does not stop the analysis of the others. */
  private parseSafe(path: string, text: string, ctx: ParseContext): FileIR | undefined {
    try {
      return this.workspaceAdapter.parseFile(path, text, ctx);
    } catch (err) {
      log.error(`failed to parse ${path}`, err);
      return undefined;
    }
  }

  // ── incremental updates ──────────────────────────────────────────────────

  private inScope(path: string | undefined): path is string {
    return path !== undefined && sourceLanguage(path) !== undefined && !!this.config && !this.config.excluded.matches(path);
  }

  private async onSaved(doc: vscode.TextDocument): Promise<void> {
    const path = this.relPath(doc.uri);
    if (!this.config || !this.inScope(path)) return;
    const started = Date.now();
    const f = this.parseSafe(path, doc.getText(), this.index.parseContext);
    if (!f) return;
    const st = await vscode.workspace.fs.stat(doc.uri).then((s) => ({ mtime: s.mtime, size: s.size }), () => undefined);
    if (st) this.stats.set(path, st);
    const change = this.index.updateFiles([f], []);
    log.info(`IR updated on save: ${path} (+${change.added.length} −${change.removed.length} ~${change.changed.length}) in ${Date.now() - started} ms`);
  }

  private async applyEvents(batch: FileEventBatch): Promise<void> {
    if (!this.config) return;
    const removed = new Set<string>();
    for (const uri of batch.deleted) {
      const p = this.relPath(uri);
      if (p === undefined) continue;
      for (const known of this.index.entries().keys()) if (known === p || known.startsWith(`${p}/`)) removed.add(known);
    }
    const toParse: Array<[string, vscode.Uri]> = [];
    for (const uri of batch.changed) {
      const p = this.relPath(uri);
      if (!this.inScope(p)) continue;
      const st = await vscode.workspace.fs.stat(uri).then((s) => ({ mtime: s.mtime, size: s.size }), () => undefined);
      if (!st) {
        if (this.index.entries().has(p)) removed.add(p);
        continue;
      }
      const old = this.stats.get(p);
      if (old && old.mtime === st.mtime && old.size === st.size && this.index.entries().has(p)) continue; // already handled on save
      this.stats.set(p, st);
      removed.delete(p);
      toParse.push([p, uri]);
    }
    if (toParse.length === 0 && removed.size === 0) return;
    const started = Date.now();
    const parsed = await this.parseWithProgress(toParse, this.index.parseContext, toParse.length > PARSE_BATCH ? 'window' : undefined);
    for (const p of removed) this.stats.delete(p);
    const change = this.index.updateFiles([...parsed.values()], [...removed]);
    this.markReady(this.index.entries().size === 0);
    log.info(`IR updated from file events: ${parsed.size} parsed, ${removed.size} removed (+${change.added.length} −${change.removed.length} ~${change.changed.length}) in ${Date.now() - started} ms`);
  }

  private setManifest(m: Manifest | undefined): void {
    this.manifest = m;
    this.manifestEmitter.fire(m);
  }

  private markReady(noFiles: boolean): void {
    setContextKey('projectMapper.noFiles', noFiles);
    setContextKey('projectMapper.ready', true);
    this.readyResolve();
  }

  // ── cache ────────────────────────────────────────────────────────────────

  private scheduleCacheWrite(): void {
    this.cacheDirty = true;
    if (this.cacheTimer) return;
    this.cacheTimer = setTimeout(() => {
      this.cacheTimer = undefined;
      void this.flushCache();
    }, CACHE_WRITE_DEBOUNCE_MS);
  }

  /** Writes `ir-cache.json` if the IR changed since the last write. */
  async flushCache(): Promise<void> {
    if (this.cacheTimer) clearTimeout(this.cacheTimer);
    this.cacheTimer = undefined;
    if (!this.cacheDirty) return;
    this.cacheDirty = false;
    const files: IrCacheFile['files'] = {};
    for (const [path, entry] of this.index.entries()) {
      const st = this.stats.get(path);
      if (!st) continue;
      const s = serializeIndexedFile(entry);
      files[path] = { mtime: st.mtime, size: st.size, fileIR: s.fileIR, ...(s.syntaxErrors ? { syntaxErrors: s.syntaxErrors } : {}) };
    }
    try {
      await this.workspaceStorage.writeIrCache({ version: IR_CACHE_FORMAT, extensionVersion: this.extensionVersion, sourceRoots: [...this.index.parseContext.sourceRoots], files });
    } catch (err) {
      log.warn('cannot write IR cache', err);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const d of this.disposables) d.dispose();
    this.manifestEmitter.dispose();
    this.workspaceAdapter.dispose();
  }
}

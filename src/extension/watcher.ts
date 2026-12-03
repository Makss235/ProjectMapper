// FR-A1.10 — source-file create/change/delete events are collected for
// 300 ms (debounce) and handed over as one batch. Folder deletions are caught by a second watcher.
import * as vscode from 'vscode';
import { SOURCE_GLOB } from '../core/languages/files';

export const WATCH_DEBOUNCE_MS = 300;

export interface FileEventBatch {
  /** Created or changed source files. */
  changed: vscode.Uri[];
  /** Deleted files or folders (a folder removes everything under it). */
  deleted: vscode.Uri[];
}

export class SourceFileWatcher implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private changed = new Map<string, vscode.Uri>();
  private deleted = new Map<string, vscode.Uri>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onBatch: (batch: FileEventBatch) => void, private readonly delayMs = WATCH_DEBOUNCE_MS) {
    const source = vscode.workspace.createFileSystemWatcher(SOURCE_GLOB);
    const any = vscode.workspace.createFileSystemWatcher('**/*', true, true, false);
    this.disposables.push(
      source, any,
      source.onDidCreate((u) => this.add(u, false)),
      source.onDidChange((u) => this.add(u, false)),
      source.onDidDelete((u) => this.add(u, true)),
      any.onDidDelete((u) => this.add(u, true)),
    );
  }

  private add(uri: vscode.Uri, deleted: boolean): void {
    const key = uri.toString();
    if (deleted) {
      this.changed.delete(key);
      this.deleted.set(key, uri);
    } else {
      this.deleted.delete(key);
      this.changed.set(key, uri);
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delayMs);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.changed.size === 0 && this.deleted.size === 0) return;
    const batch: FileEventBatch = { changed: [...this.changed.values()], deleted: [...this.deleted.values()] };
    this.changed = new Map();
    this.deleted = new Map();
    this.onBatch(batch);
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }
}

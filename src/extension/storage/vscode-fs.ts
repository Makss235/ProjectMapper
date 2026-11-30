// StorageFs over `vscode.workspace.fs` (works in Remote SSH/WSL/Containers, STOR-06).
import * as vscode from 'vscode';
import { dirOf, tempNameFor, type StorageFs } from './storage-fs';

function isNotFound(err: unknown): boolean {
  return err instanceof vscode.FileSystemError && (err.code === 'FileNotFound' || err.code === 'EntryNotFound');
}

export function createVscodeFs(base: vscode.Uri): StorageFs {
  const uri = (path: string): vscode.Uri => (path === '' ? base : vscode.Uri.joinPath(base, ...path.split('/')));
  return {
    async read(path) {
      try {
        return await vscode.workspace.fs.readFile(uri(path));
      } catch (err) {
        if (isNotFound(err)) return undefined;
        throw err;
      }
    },
    async writeAtomic(path, data) {
      const dir = dirOf(path);
      await vscode.workspace.fs.createDirectory(uri(dir));
      const tmp = tempNameFor(path);
      await vscode.workspace.fs.writeFile(uri(tmp), data);
      try {
        await vscode.workspace.fs.rename(uri(tmp), uri(path), { overwrite: true });
      } catch (err) {
        await vscode.workspace.fs.delete(uri(tmp)).then(undefined, () => undefined);
        throw err;
      }
    },
    async delete(path) {
      try {
        await vscode.workspace.fs.delete(uri(path), { recursive: true, useTrash: false });
      } catch (err) {
        if (!isNotFound(err)) throw err;
      }
    },
    async exists(path) {
      try {
        await vscode.workspace.fs.stat(uri(path));
        return true;
      } catch (err) {
        if (isNotFound(err)) return false;
        throw err;
      }
    },
  };
}

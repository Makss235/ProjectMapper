// §5.6.2 — workspace storage (`context.storageUri`, outside the repository): IR cache, draft,
// apply snapshot, positions. Files are JSON; a broken file is treated as missing.
import type { IrCacheFile } from '../../shared/storage';
import { decodeText, encodeText, type StorageFs } from './storage-fs';

export const IR_CACHE_FILE = 'ir-cache.json';
/** Bump when the cached FileIR shape or the parser output changes. */
export const IR_CACHE_FORMAT = 1;

export class WorkspaceStorage {
  constructor(private readonly fs: StorageFs, private readonly onWarning: (message: string, err?: unknown) => void = () => undefined) {}

  async readJson<T>(path: string): Promise<T | undefined> {
    const data = await this.fs.read(path);
    if (!data) return undefined;
    try {
      return JSON.parse(decodeText(data)) as T;
    } catch (err) {
      this.onWarning(`workspace storage: cannot parse ${path}`, err);
      return undefined;
    }
  }

  /** Compact JSON (workspace storage is not versioned, STOR-01 applies to `.diagrams` only). */
  async writeJson(path: string, value: unknown): Promise<void> {
    await this.fs.writeAtomic(path, encodeText(JSON.stringify(value)));
  }

  delete(path: string): Promise<void> {
    return this.fs.delete(path);
  }

  /** IR cache; undefined if missing, of another format, or written by another extension version. */
  async readIrCache(extensionVersion: string): Promise<IrCacheFile | undefined> {
    const c = await this.readJson<Partial<IrCacheFile>>(IR_CACHE_FILE);
    if (!c || c.version !== IR_CACHE_FORMAT || c.extensionVersion !== extensionVersion || !c.files || typeof c.files !== 'object') return undefined;
    return c as IrCacheFile;
  }

  writeIrCache(cache: IrCacheFile): Promise<void> {
    return this.writeJson(IR_CACHE_FILE, cache);
  }
}

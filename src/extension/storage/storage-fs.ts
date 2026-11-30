// Minimal file-system interface used by the storages (STOR-06). Paths are relative to the storage
// base ("/" separator). The VS Code implementation lives in vscode-fs.ts; unit tests use Node fs.

export interface StorageFs {
  /** File contents, or undefined if the file does not exist. */
  read(path: string): Promise<Uint8Array | undefined>;
  /** Writes atomically: temporary file + rename. Creates parent folders. */
  writeAtomic(path: string, data: Uint8Array): Promise<void>;
  delete(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
}

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

export function decodeText(data: Uint8Array): string {
  const text = decoder.decode(data);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function encodeText(text: string): Uint8Array {
  return encoder.encode(text);
}

export function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

export function tempNameFor(path: string): string {
  return `${path}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.tmp`;
}

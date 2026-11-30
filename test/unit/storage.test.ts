// STOR-01…06 on a temporary folder through the StorageFs interface (§11.1 unit/storage).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RepoStorage, type InvalidFile } from '../../src/extension/storage/repo-storage';
import { tempNameFor, type StorageFs } from '../../src/extension/storage/storage-fs';
import { IR_CACHE_FORMAT, WorkspaceStorage } from '../../src/extension/storage/workspace-storage';

function nodeFs(base: string): StorageFs {
  const abs = (p: string): string => join(base, ...p.split('/'));
  return {
    read: (p) => fsp.readFile(abs(p)).then((b) => new Uint8Array(b), () => undefined),
    writeAtomic: async (p, data) => {
      await fsp.mkdir(dirname(abs(p)), { recursive: true });
      const tmp = abs(tempNameFor(p));
      await fsp.writeFile(tmp, data);
      await fsp.rename(tmp, abs(p));
    },
    delete: (p) => fsp.rm(abs(p), { recursive: true, force: true }),
    exists: (p) => fsp.access(abs(p)).then(() => true, () => false),
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pm-storage-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('RepoStorage', () => {
  it('reading does not create .diagrams (STOR-02)', async () => {
    const repo = new RepoStorage(nodeFs(dir));
    expect(await repo.readManifest()).toBeUndefined();
    expect(existsSync(join(dir, '.diagrams'))).toBe(false);
  });

  it('writes deterministic JSON atomically (STOR-01, STOR-06)', async () => {
    const repo = new RepoStorage(nodeFs(dir));
    await repo.write('.diagrams/notes/requests.sessions.json', 'notes', { version: 1, notes: { 'requests.sessions.Session': 'b', 'requests.sessions.A': 'a' } });
    const text = readFileSync(join(dir, '.diagrams/notes/requests.sessions.json'), 'utf8');
    expect(text).toBe('{\n  "notes": {\n    "requests.sessions.A": "a",\n    "requests.sessions.Session": "b"\n  },\n  "version": 1\n}\n');
    expect(readdirSync(join(dir, '.diagrams/notes'))).toEqual(['requests.sessions.json']);
  });

  it('reads a valid manifest', async () => {
    mkdirSync(join(dir, '.diagrams'));
    writeFileSync(join(dir, '.diagrams/manifest.json'), '\uFEFF{"version":1,"language":"python","sourceRoots":["lib"],"diagrams":[]}');
    expect((await new RepoStorage(nodeFs(dir)).readManifest())?.sourceRoots).toEqual(['lib']);
  });

  it('an invalid file is reported once, ignored and never overwritten (STOR-03)', async () => {
    mkdirSync(join(dir, '.diagrams'));
    const path = join(dir, '.diagrams/manifest.json');
    writeFileSync(path, '{"version":2}');
    const reported: InvalidFile[] = [];
    const repo = new RepoStorage(nodeFs(dir), (f) => reported.push(f));
    expect(await repo.readManifest()).toBeUndefined();
    expect(await repo.readManifest()).toBeUndefined();
    expect(reported.map((r) => r.path)).toEqual(['.diagrams/manifest.json']);
    expect(reported[0].errors.length).toBeGreaterThan(0);
    await expect(repo.write('.diagrams/manifest.json', 'manifest', { version: 1, language: 'python', diagrams: [] })).rejects.toThrow();
    expect(readFileSync(path, 'utf8')).toBe('{"version":2}');
    writeFileSync(path, 'not json');
    expect(await repo.readManifest()).toBeUndefined();
  });

  it('refuses to write outside .diagrams or invalid data', async () => {
    const repo = new RepoStorage(nodeFs(dir));
    await expect(repo.write('x.json', 'notes', { version: 1, notes: {} })).rejects.toThrow();
    await expect(repo.write('.diagrams/manifest.json', 'manifest', { version: 1 } as never)).rejects.toThrow();
    expect(existsSync(join(dir, '.diagrams'))).toBe(false);
  });
});

describe('WorkspaceStorage', () => {
  it('IR cache round-trip and version checks', async () => {
    const ws = new WorkspaceStorage(nodeFs(dir));
    expect(await ws.readIrCache('1.0.0')).toBeUndefined();
    await ws.writeIrCache({ version: IR_CACHE_FORMAT, extensionVersion: '1.0.0', sourceRoots: ['src'], files: {} });
    expect((await ws.readIrCache('1.0.0'))?.sourceRoots).toEqual(['src']);
    expect(await ws.readIrCache('1.0.1')).toBeUndefined();
    writeFileSync(join(dir, 'ir-cache.json'), '{broken');
    expect(await ws.readIrCache('1.0.0')).toBeUndefined();
  });
});

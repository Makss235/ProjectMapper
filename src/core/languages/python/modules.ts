// FR-A1.2 / FR-A1.3 — module FQNs and source roots.
import type { FQN } from '../../../shared/ir';
import type { ParseContext } from '../adapter';

/** Normalizes a relative path: "/" separator, no leading "./", no trailing "/". "." stays ".". */
export function normalizeRelPath(p: string): string {
  let s = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s === '' ? '.' : s;
}

export function dirnameOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '.' : path.slice(0, i);
}

export function basenameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function isInitFile(path: string): boolean {
  return basenameOf(path) === '__init__.py';
}

/** Path of `path` relative to `root` ("." = workspace root), or undefined if not inside. */
function relativeTo(root: string, path: string): string | undefined {
  if (root === '.') return path;
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined;
}

/**
 * Module FQN of a `.py` file (FR-A1.2): path relative to the nearest (longest) source root, without
 * `.py`, `/` → `.`; `__init__.py` → package FQN. Files outside all roots → FQN from the workspace
 * root. Returns undefined for non-Python files and for a `__init__.py` lying directly in a root.
 */
export function moduleFqnOf(path: string, sourceRoots: readonly string[]): FQN | undefined {
  const p = normalizeRelPath(path);
  if (!p.endsWith('.py')) return undefined;
  let rel: string | undefined;
  let best = -1;
  for (const r of sourceRoots.map(normalizeRelPath)) {
    const candidate = relativeTo(r, p);
    const len = r === '.' ? 0 : r.length;
    if (candidate !== undefined && len > best) {
      rel = candidate;
      best = len;
    }
  }
  rel ??= p;
  let noExt = rel.slice(0, -3);
  if (noExt === '__init__') return undefined;
  if (noExt.endsWith('/__init__')) noExt = noExt.slice(0, -'/__init__'.length);
  return noExt.split('/').join('.');
}

export function createParseContext(sourceRoots: readonly string[]): ParseContext {
  const roots = sourceRoots.map(normalizeRelPath);
  return { sourceRoots: roots, moduleFqnOf: (path) => moduleFqnOf(path, roots) };
}

export interface SourceRootOptions {
  /** `projectMapper.sourceRoots` */
  setting?: readonly string[];
  /** `.diagrams/manifest.json` → `sourceRoots` */
  manifest?: readonly string[];
}

/**
 * Source roots (FR-A1.3), first that applies: setting (non-empty) → manifest → `["src"]` if `src/`
 * contains at least one package (a folder with `.py`) → `["."]`. `files` are workspace-relative paths.
 */
export function detectSourceRoots(files: Iterable<string>, opts: SourceRootOptions = {}): string[] {
  const clean = (a: readonly string[] | undefined): string[] =>
    (a ?? []).map((s) => s.trim()).filter((s) => s !== '').map(normalizeRelPath);
  const fromSetting = clean(opts.setting);
  if (fromSetting.length > 0) return fromSetting;
  const fromManifest = clean(opts.manifest);
  if (fromManifest.length > 0) return fromManifest;
  for (const f of files) {
    const p = normalizeRelPath(f);
    if (p.startsWith('src/') && p.endsWith('.py') && p.slice(4).includes('/')) return ['src'];
  }
  return ['.'];
}

/** Parent package FQN of a module/package FQN ("a.b.c" → "a.b"; "a" → undefined). */
export function parentFqn(fqn: FQN): FQN | undefined {
  const i = fqn.lastIndexOf('.');
  return i < 0 ? undefined : fqn.slice(0, i);
}

/** Visibility by name (FR-A1.1): `__x__` → public, `__x` → private, `_x` → protected. */
export function visibilityOf(name: string): 'public' | 'protected' | 'private' {
  if (name.startsWith('__') && name.endsWith('__') && name.length > 4) return 'public';
  if (name.startsWith('__')) return 'private';
  if (name.startsWith('_')) return 'protected';
  return 'public';
}

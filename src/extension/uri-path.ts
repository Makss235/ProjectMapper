// Workspace-relative paths of URIs (no `vscode` import, unit-tested).

/**
 * Path of `uri` relative to the folder `root` ("/" separators), or undefined if it is outside.
 * On Windows the comparison ignores case: VS Code hands out both `/d:/…` and `/D:/…` for the same
 * folder (workspace folder vs. search / watcher results), and the file system is case-insensitive.
 * The returned part keeps the casing of `uri`.
 */
export function relativeUriPath(root: { scheme: string; authority: string; path: string }, uri: { scheme: string; authority: string; path: string }, ignoreCase: boolean): string | undefined {
  if (uri.scheme !== root.scheme || uri.authority.toLowerCase() !== root.authority.toLowerCase()) return undefined;
  const base = root.path.endsWith('/') ? root.path : `${root.path}/`;
  const path = uri.path;
  const prefix = path.slice(0, base.length);
  const same = ignoreCase ? prefix.toLowerCase() === base.toLowerCase() : prefix === base;
  return same && path.length > base.length ? path.slice(base.length) : undefined;
}

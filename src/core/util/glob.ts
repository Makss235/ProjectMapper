// Minimal glob matcher for workspace-relative paths ("/" separator), compatible with the subset of
// VS Code glob syntax used by `projectMapper.exclude` / `files.exclude`: `**`, `*`, `?`, `{a,b}`, `[...]`.
// A path matches a pattern if the path itself or any of its parent folders matches
// (`**/.git` excludes everything inside `.git`).

function escapeRegex(ch: string): string {
  return /[.+^${}()|\\]/.test(ch) ? `\\${ch}` : ch;
}

/** Converts a glob pattern into an anchored regular expression. */
export function globToRegExp(glob: string): RegExp {
  let re = '';
  let i = 0;
  let braceDepth = 0;
  const g = glob.replace(/\\/g, '/').replace(/^\.\//, '');
  while (i < g.length) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        const atStart = i === 0 || g[i - 1] === '/';
        const atEnd = i + 2 === g.length || g[i + 2] === '/';
        if (atStart && atEnd) {
          if (i + 2 === g.length) {
            re += '.*';
            i += 2;
          } else {
            re += '(?:.*/)?';
            i += 3;
          }
          continue;
        }
        re += '.*';
        i += 2;
        continue;
      }
      re += '[^/]*';
      i += 1;
      continue;
    }
    if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      braceDepth++;
      re += '(?:';
    } else if (c === '}' && braceDepth > 0) {
      braceDepth--;
      re += ')';
    } else if (c === ',' && braceDepth > 0) {
      re += '|';
    } else if (c === '[') {
      const close = g.indexOf(']', i + 1);
      if (close < 0) {
        re += '\\[';
      } else {
        let body = g.slice(i + 1, close).replace(/\\/g, '\\\\');
        if (body.startsWith('!')) body = `^${body.slice(1)}`;
        re += `[${body}]`;
        i = close;
      }
    } else {
      re += escapeRegex(c);
    }
    i += 1;
  }
  return new RegExp(`^${re}$`);
}

export interface GlobSet {
  /** True if `path` or one of its parent folders matches any pattern. */
  matches(path: string): boolean;
}

export function createGlobSet(patterns: readonly string[]): GlobSet {
  const regexes = patterns.filter((p) => p.trim() !== '').map(globToRegExp);
  return {
    matches(path: string): boolean {
      if (regexes.length === 0) return false;
      const p = path.replace(/\\/g, '/').replace(/^\.\//, '');
      let end = p.length;
      for (;;) {
        const candidate = p.slice(0, end);
        if (regexes.some((r) => r.test(candidate))) return true;
        end = p.lastIndexOf('/', end - 1);
        if (end <= 0) return false;
      }
    },
  };
}

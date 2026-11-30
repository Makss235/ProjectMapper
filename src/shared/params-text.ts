// Parameter list text ↔ Param[] for forms (FR-C1.2 «параметры (строка вида `a: int, b=0`)»).
// Shared by the webview (parsing the form input) and core (rendering, validation). Only types.
import type { Param } from './ir';

/** Splits at top-level commas (not inside brackets / parentheses / strings). */
export function splitTopLevel(text: string, sep = ','): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === '\\') { cur += text[++i] ?? ''; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if ('([{'.includes(ch)) depth++;
    else if (')]}'.includes(ch)) depth--;
    if (ch === sep && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim() !== '' || out.length > 0) out.push(cur);
  return out.map((s) => s.trim());
}

/** Index of the first top-level `ch` (outside brackets and strings), or -1. */
function topLevelIndex(text: string, ch: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ch && depth === 0) return i;
  }
  return -1;
}

/**
 * Parses `a, b: int = 0, *args, c, **kw` (with `/` and `*` separators) into Param[]. A leading
 * `self` / `cls` is dropped. Syntax is checked later by the validator (tree-sitter).
 */
export function parseParamsText(text: string): Param[] {
  const parts = splitTopLevel(text).filter((p) => p !== '');
  const out: Param[] = [];
  let keywordOnly = false;
  parts.forEach((raw, index) => {
    if (raw === '/') {
      for (const p of out) if (p.kind === 'positional') p.kind = 'positional-only';
      return;
    }
    if (raw === '*') {
      keywordOnly = true;
      return;
    }
    let s = raw;
    let kind: Param['kind'] = keywordOnly ? 'keyword-only' : 'positional';
    if (s.startsWith('**')) {
      kind = 'kwargs';
      s = s.slice(2);
    } else if (s.startsWith('*')) {
      kind = 'varargs';
      keywordOnly = true;
      s = s.slice(1);
    }
    const eq = topLevelIndex(s, '=');
    const def = eq >= 0 ? s.slice(eq + 1).trim() : undefined;
    const head = eq >= 0 ? s.slice(0, eq) : s;
    const colon = topLevelIndex(head, ':');
    const name = (colon >= 0 ? head.slice(0, colon) : head).trim();
    const type = colon >= 0 ? head.slice(colon + 1).trim() : undefined;
    if (index === 0 && (name === 'self' || name === 'cls') && kind === 'positional' && type === undefined && def === undefined) return;
    const p: Param = { name, kind };
    if (type) p.type = type;
    if (def !== undefined) p.default = def;
    out.push(p);
  });
  return out;
}

/** Python source of a parameter list (without parentheses), incl. `/` and `*` markers. */
export function paramsSource(params: readonly Param[]): string {
  const parts: string[] = [];
  const hasVarargs = params.some((p) => p.kind === 'varargs');
  let keywordMarker = false;
  params.forEach((p, i) => {
    if (p.kind === 'keyword-only' && !hasVarargs && !keywordMarker) {
      parts.push('*');
      keywordMarker = true;
    }
    const prefix = p.kind === 'varargs' ? '*' : p.kind === 'kwargs' ? '**' : '';
    const type = p.type !== undefined ? `: ${p.type}` : '';
    const def = p.default !== undefined ? (p.type !== undefined ? ` = ${p.default}` : `=${p.default}`) : '';
    parts.push(`${prefix}${p.name}${type}${def}`);
    if (p.kind === 'positional-only' && params[i + 1]?.kind !== 'positional-only') parts.push('/');
  });
  return parts.join(', ');
}

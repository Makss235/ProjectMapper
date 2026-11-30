// FR-A1.6 — element description: docstring, else the comment block right above the definition;
// for fields — a trailing comment on the same line or the comment block above.
import type { Node } from 'web-tree-sitter';

const STRING_TYPES = new Set(['string', 'concatenated_string']);

/** The docstring statement of a block (module root or `body`), if any. */
export function docstringStatement(body: Node | null): Node | undefined {
  if (!body) return undefined;
  for (const child of body.namedChildren) {
    if (!child || child.type === 'comment') continue;
    if (child.type !== 'expression_statement') return undefined;
    const expr = child.namedChildren.filter((c) => c && c.type !== 'comment');
    if (expr.length === 1 && expr[0] && STRING_TYPES.has(expr[0].type) && isDocString(expr[0])) return child;
    return undefined;
  }
  return undefined;
}

function stringPieces(node: Node): Node[] {
  return node.type === 'concatenated_string' ? node.namedChildren.filter((c): c is Node => c?.type === 'string') : [node];
}

function isDocString(node: Node): boolean {
  return stringPieces(node).every((s) => {
    const start = s.namedChildren.find((c) => c?.type === 'string_start');
    const prefix = (start?.text ?? '').replace(/['"]/g, '').toLowerCase();
    return !prefix.includes('f') && !prefix.includes('b') && !s.namedChildren.some((c) => c?.type === 'interpolation');
  });
}

const SIMPLE_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', a: '\x07', b: '\b', f: '\f', v: '\v', '0': '\0' };

function decodeEscapes(s: string): string {
  return s.replace(/\\(?:\r\n|\n|x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|U([0-9a-fA-F]{8})|(.))/g, (m, x?: string, u?: string, U?: string, ch?: string) => {
    const hex = x ?? u ?? U;
    if (hex) {
      const code = parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    if (ch === undefined) return ''; // line continuation
    return SIMPLE_ESCAPES[ch] ?? m;
  });
}

/** Raw value of a string literal (no quotes, no prefix); escapes decoded unless the string is raw. */
function stringValue(s: Node): string {
  const start = s.namedChildren.find((c) => c?.type === 'string_start');
  const end = s.namedChildren.find((c) => c?.type === 'string_end');
  if (!start || !end) return '';
  const text = s.text;
  const body = text.slice(start.endIndex - s.startIndex, end.startIndex - s.startIndex);
  const raw = start.text.replace(/['"]/g, '').toLowerCase().includes('r');
  return raw ? body : decodeEscapes(body);
}

/** Equivalent of Python's `inspect.cleandoc`. */
export function cleandoc(doc: string): string {
  const lines = doc.replace(/\r\n?/g, '\n').split('\n').map(expandTabs);
  let margin = Infinity;
  for (const line of lines.slice(1)) {
    const content = line.trimStart();
    if (content !== '') margin = Math.min(margin, line.length - content.length);
  }
  lines[0] = lines[0].trimStart();
  if (margin !== Infinity) for (let i = 1; i < lines.length; i++) lines[i] = lines[i].slice(margin);
  while (lines.length > 0 && lines[0].trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines.join('\n');
}

function expandTabs(line: string): string {
  if (!line.includes('\t')) return line;
  let out = '';
  for (const ch of line) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
  return out;
}

/** Cleaned docstring text of a block, or undefined. */
export function docstringOf(body: Node | null): string | undefined {
  const stmt = docstringStatement(body);
  if (!stmt) return undefined;
  const expr = stmt.namedChildren.find((c) => c && c.type !== 'comment');
  if (!expr) return undefined;
  const text = cleandoc(stringPieces(expr).map(stringValue).join(''));
  return text === '' ? undefined : text;
}

const IGNORED_COMMENT = /^(?:!|\s*-\*-\s*coding|\s*type:|\s*noqa|\s*pragma|\s*fmt:|\s*pylint:)/i;

/** undefined — not a comment line; null — a service comment (ignored). */
function commentText(line: string): string | null | undefined {
  const t = line.trim();
  if (!t.startsWith('#')) return undefined;
  const body = t.slice(1);
  if (IGNORED_COMMENT.test(body)) return null;
  return (body.startsWith(' ') ? body.slice(1) : body).trimEnd();
}

/**
 * Continuous block of `# …` lines directly above `line` (0-based, the first line of the element
 * including decorators), without blank lines in between. Service comments are skipped.
 */
export function commentsAbove(lines: readonly string[], line: number): string | undefined {
  const collected: string[] = [];
  for (let i = line - 1; i >= 0; i--) {
    const text = commentText(lines[i]);
    if (text === undefined) break;
    if (text !== null) collected.push(text);
  }
  const kept = collected.reverse();
  while (kept.length > 0 && kept[0] === '') kept.shift();
  while (kept.length > 0 && kept[kept.length - 1] === '') kept.pop();
  return kept.length > 0 ? kept.join('\n') : undefined;
}

/** Comment at the end of line `row` after column `col` (field descriptions: `x = 0  # text`). */
export function trailingComment(lines: readonly string[], row: number, col: number): string | undefined {
  const rest = (lines[row] ?? '').slice(col);
  const t = rest.trim();
  if (!t.startsWith('#')) return undefined;
  const text = commentText(t);
  return text ? text : undefined;
}

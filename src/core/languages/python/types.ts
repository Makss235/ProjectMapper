// FR-A1.7 — field types; FR-A1.4 — class references in annotations (association / dependency).
// Annotations are parsed textually (a small type-expression parser), so string annotations ("X")
// are handled exactly like regular ones.
import type { Node } from 'web-tree-sitter';
import type { RawTypeRef } from '../adapter';

export type Multiplicity = RawTypeRef['multiplicity'];

type TypeExpr =
  | { kind: 'name'; name: string; args?: TypeExpr[] }
  | { kind: 'none' }
  | { kind: 'union'; items: TypeExpr[] }
  | { kind: 'list'; items: TypeExpr[] }
  | { kind: 'ellipsis' }
  | { kind: 'other' };

type Token = { t: 'name' | 'str' | 'punct' | 'other'; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const re = /\s+|(\.\.\.)|([\p{L}_][\p{L}\p{N}_]*(?:\s*\.\s*[\p{L}_][\p{L}\p{N}_]*)*)|([rRuUbB]{0,2}(?:'''[\s\S]*?'''|"""[\s\S]*?"""|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"))|([[\](),|])|(.)/uy;
  let m: RegExpExecArray | null;
  while (re.lastIndex < src.length && (m = re.exec(src)) !== null) {
    if (m[1]) out.push({ t: 'punct', v: '...' });
    else if (m[2]) out.push({ t: 'name', v: m[2].replace(/\s+/g, '') });
    else if (m[3]) {
      const s = m[3].replace(/^[rRuUbB]+/, '');
      const q = s.startsWith('"""') || s.startsWith("'''") ? 3 : 1;
      out.push({ t: 'str', v: s.slice(q, s.length - q) });
    } else if (m[4]) out.push({ t: 'punct', v: m[4] });
    else if (m[5]) out.push({ t: 'other', v: m[5] });
  }
  return out;
}

const MAX_DEPTH = 8;

function parseTypeExpr(src: string, depth = 0): TypeExpr {
  if (depth > MAX_DEPTH) return { kind: 'other' };
  const toks = tokenize(src);
  let i = 0;
  const peek = (): Token | undefined => toks[i];
  const isPunct = (v: string): boolean => peek()?.t === 'punct' && peek()?.v === v;

  function union(): TypeExpr {
    const items = [term()];
    while (isPunct('|')) {
      i++;
      items.push(term());
    }
    return items.length === 1 ? items[0] : { kind: 'union', items };
  }

  function args(close: string): TypeExpr[] {
    const items: TypeExpr[] = [];
    while (i < toks.length && !isPunct(close)) {
      items.push(union());
      if (isPunct(',')) i++;
      else break;
    }
    if (isPunct(close)) i++;
    return items;
  }

  function term(): TypeExpr {
    const tok = peek();
    if (!tok) return { kind: 'other' };
    i++;
    if (tok.t === 'str') return parseTypeExpr(tok.v, depth + 1);
    if (tok.t === 'punct' && tok.v === '...') return { kind: 'ellipsis' };
    if (tok.t === 'punct' && tok.v === '[') return { kind: 'list', items: args(']') };
    if (tok.t === 'punct' && tok.v === '(') {
      const items = args(')');
      return items.length === 1 ? items[0] : { kind: 'list', items };
    }
    if (tok.t === 'name') {
      if (tok.v === 'None') return { kind: 'none' };
      if (isPunct('[')) {
        i++;
        return { kind: 'name', name: tok.v, args: args(']') };
      }
      return { kind: 'name', name: tok.v };
    }
    return { kind: 'other' };
  }

  const result = union();
  return i === toks.length ? result : { kind: 'other' };
}

const OPTIONAL = new Set(['Optional']);
const UNION = new Set(['Union']);
const COLLECTIONS = new Set([
  'list', 'List', 'set', 'Set', 'frozenset', 'FrozenSet', 'tuple', 'Tuple', 'Sequence', 'MutableSequence',
  'Iterable', 'Iterator', 'Collection', 'AbstractSet', 'MutableSet', 'Deque', 'deque',
]);
const MAPPINGS = new Set(['dict', 'Dict', 'Mapping', 'MutableMapping', 'DefaultDict', 'defaultdict', 'OrderedDict']);
const TRANSPARENT = new Set(['ClassVar', 'Final', 'Annotated', 'Type', 'type', 'Required', 'NotRequired', 'ReadOnly']);
const OPAQUE = new Set(['Literal', 'Callable', 'Generator', 'AsyncGenerator', 'Coroutine', 'Awaitable', 'TypeGuard', 'TypeIs', 'Unpack']);
/** Names that can never be project classes in practice; skipped to keep the IR small. */
const NOT_A_CLASS = new Set([
  'int', 'float', 'complex', 'str', 'bytes', 'bytearray', 'bool', 'object', 'Any', 'NoReturn', 'Never', 'Self',
  'LiteralString', 'memoryview', 'range', 'slice',
]);

function combine(a: Multiplicity, b: Multiplicity): Multiplicity {
  if (a === '*' || b === '*') return '*';
  if (a === '0..1' || b === '0..1') return '0..1';
  return '1';
}

function lastSegment(dotted: string): string {
  return dotted.slice(dotted.lastIndexOf('.') + 1);
}

function collect(e: TypeExpr, mult: Multiplicity, out: Array<{ name: string; multiplicity: Multiplicity }>): void {
  switch (e.kind) {
    case 'union': {
      const hasNone = e.items.some((x) => x.kind === 'none');
      const m = hasNone ? combine(mult, '0..1') : mult;
      for (const item of e.items) collect(item, m, out);
      return;
    }
    case 'list':
      for (const item of e.items) collect(item, mult, out);
      return;
    case 'name': {
      const base = lastSegment(e.name);
      const a = e.args;
      if (OPTIONAL.has(base)) {
        for (const x of a ?? []) collect(x, combine(mult, '0..1'), out);
      } else if (UNION.has(base)) {
        collect({ kind: 'union', items: a ?? [] }, mult, out);
      } else if (COLLECTIONS.has(base)) {
        for (const x of a ?? []) collect(x, '*', out);
      } else if (MAPPINGS.has(base)) {
        if (a && a.length >= 2) collect(a[1], '*', out);
      } else if (TRANSPARENT.has(base)) {
        if (a && a.length >= 1) collect(a[0], mult, out);
      } else if (!OPAQUE.has(base) && !NOT_A_CLASS.has(e.name)) {
        // A class (possibly generic: `Container[X]` references `Container`).
        out.push({ name: e.name, multiplicity: mult });
      }
      return;
    }
    default:
      return;
  }
}

/** Class references in an annotation, wrappers unwrapped (FR-A1.4). Duplicates removed. */
export function typeRefsOf(annotation: string): Array<{ name: string; multiplicity: Multiplicity }> {
  const out: Array<{ name: string; multiplicity: Multiplicity }> = [];
  collect(parseTypeExpr(annotation), '1', out);
  const seen = new Set<string>();
  return out.filter((r) => {
    const key = `${r.name}|${r.multiplicity}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Type text "as written", whitespace normalized. */
export function annotationText(node: Node): string {
  return node.text.replace(/\s+/g, ' ').trim();
}

/** FR-A1.7: type of a literal value; undefined for `None` and non-literals. */
export function literalType(value: Node | null): string | undefined {
  if (!value) return undefined;
  switch (value.type) {
    case 'integer': return 'int';
    case 'float': return 'float';
    case 'true': case 'false': return 'bool';
    case 'string': {
      const start = value.namedChildren.find((c) => c?.type === 'string_start');
      return /b/i.test((start?.text ?? '').replace(/['"]/g, '')) ? 'bytes' : 'str';
    }
    case 'concatenated_string': return literalType(value.namedChildren[0] ?? null);
    case 'list': case 'list_comprehension': return 'list';
    case 'dictionary': case 'dictionary_comprehension': return 'dict';
    case 'set': case 'set_comprehension': return 'set';
    case 'tuple': return 'tuple';
    case 'unary_operator': {
      const arg = value.childForFieldName('argument');
      return arg && (arg.type === 'integer' || arg.type === 'float') ? arg.type === 'integer' ? 'int' : 'float' : undefined;
    }
    case 'parenthesized_expression': return literalType(value.namedChildren.find((c) => c?.type !== 'comment') ?? null);
    default: return undefined;
  }
}

// FR-B5.1 — implementation status of a function / method; FR-B5.2 — see core/ir/aggregate.ts for aggregates.
import type { Node } from 'web-tree-sitter';
import { docstringStatement } from './describe';

/** Statements of a body after the docstring, without comments. */
export function effectiveStatements(body: Node | null): Node[] {
  if (!body) return [];
  const doc = docstringStatement(body);
  return body.namedChildren.filter((c): c is Node => c !== null && c.type !== 'comment' && (!doc || c.id !== doc.id));
}

function isNotImplementedRaise(stmt: Node): boolean {
  if (stmt.type !== 'raise_statement') return false;
  const exc = stmt.namedChildren.find((c) => c && c.type !== 'comment');
  if (!exc) return false;
  if (exc.type === 'identifier') return exc.text === 'NotImplementedError';
  if (exc.type === 'call') return exc.childForFieldName('function')?.text === 'NotImplementedError';
  return false;
}

function isEllipsisStatement(stmt: Node): boolean {
  if (stmt.type !== 'expression_statement') return false;
  const expr = stmt.namedChildren.filter((c) => c && c.type !== 'comment');
  return expr.length === 1 && expr[0]?.type === 'ellipsis';
}

/** Status of a function/method body; `abstract` is decided by the caller (decorators, Protocol). */
export function bodyStatus(body: Node | null): 'implemented' | 'stub' {
  const stmts = effectiveStatements(body);
  if (stmts.length === 0) return 'stub';
  if (stmts.length > 1) return 'implemented';
  const s = stmts[0];
  if (s.type === 'pass_statement' || isEllipsisStatement(s) || isNotImplementedRaise(s)) return 'stub';
  return 'implemented';
}

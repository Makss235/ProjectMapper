// PROTO-02: every message from the webview is validated (type guard by `type` and required fields).
// Invalid messages are ignored by the caller and logged.
import type { Positions, Scope } from '../../shared/diagram-model';
import type { DraftOp } from '../../shared/draft';
import type { Param, ParamKind } from '../../shared/ir';
import type { ToExtension } from '../../shared/protocol';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isOptStr = (v: unknown): boolean => v === undefined || typeof v === 'string';
const isOptBool = (v: unknown): boolean => v === undefined || typeof v === 'boolean';
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const PARAM_KINDS: readonly ParamKind[] = ['positional', 'positional-only', 'keyword-only', 'varargs', 'kwargs'];

export function isParam(v: unknown): v is Param {
  return isObj(v) && isStr(v.name) && isOptStr(v.type) && isOptStr(v.default)
    && isStr(v.kind) && (PARAM_KINDS as readonly string[]).includes(v.kind);
}

export function isScope(v: unknown): v is Scope {
  if (!isObj(v) || !isStr(v.kind)) return false;
  switch (v.kind) {
    case 'package':
    case 'module':
    case 'class':
      return isStr(v.fqn);
    case 'custom':
      return isStr(v.diagramId);
    case 'selection':
      return isStrArray(v.fqns);
    default:
      return false;
  }
}

export function isPositions(v: unknown): v is Positions {
  if (!isObj(v)) return false;
  return Object.values(v).every((p) => isObj(p) && isFiniteNum(p.x) && isFiniteNum(p.y));
}

export function isDraftOp(v: unknown): v is DraftOp {
  if (!isObj(v) || !isStr(v.op) || !isStr(v.id)) return false;
  switch (v.op) {
    case 'addModule':
      return isStr(v.package) && isStr(v.name);
    case 'addClass':
      return isStr(v.module) && isStr(v.name) && isStrArray(v.bases) && isOptStr(v.description);
    case 'addMethod':
      return isStr(v.owner) && isStr(v.name) && Array.isArray(v.params) && v.params.every(isParam)
        && isOptStr(v.returns) && (v.kind === 'instance' || v.kind === 'static' || v.kind === 'class')
        && isOptBool(v.async) && isOptStr(v.description);
    case 'addField':
      return isStr(v.owner) && isStr(v.name) && isOptStr(v.type);
    case 'addBase':
    case 'removeBase':
      return isStr(v.cls) && isStr(v.base);
    case 'delete':
      return isStr(v.target) && isOptStr(v.expectBodyHash) && isOptStr(v.expectSignatureHash);
    case 'rename':
      return isStr(v.target) && isStr(v.newName);
    case 'changeSignature':
      return isStr(v.target) && Array.isArray(v.params) && v.params.every(isParam) && isOptStr(v.returns);
    case 'changeFieldType':
      return isStr(v.target) && isStr(v.type);
    default:
      return false;
  }
}

/** Returns the message if it is a valid `ToExtension`, otherwise `undefined`. */
export function parseToExtension(raw: unknown): ToExtension | undefined {
  if (!isObj(raw) || !isStr(raw.type)) return undefined;
  const m = raw;
  const ok = ((): boolean => {
    switch (m.type) {
      case 'ready':
        return m.panel === 'main' || m.panel === 'compare';
      case 'navigate':
        return isScope(m.scope) && isOptStr(m.focus);
      case 'select':
        return m.fqn === null || isStr(m.fqn);
      case 'openInEditor':
        return isStr(m.fqn);
      case 'search':
        return isStr(m.requestId) && isStr(m.query);
      case 'positions/save':
        return isStr(m.scopeKey) && isPositions(m.positions);
      case 'positions/reset':
        return isStr(m.scopeKey);
      case 'draft/add':
        return isStr(m.requestId) && isDraftOp(m.op);
      case 'draft/remove':
        return isStr(m.opId);
      case 'draft/undo':
      case 'draft/redo':
      case 'draft/apply':
      case 'draft/discardAll':
        return true;
      case 'note/save':
        return isStr(m.fqn) && isStr(m.text);
      case 'diagram/create':
        return isStr(m.title);
      case 'diagram/addElements':
        return isStr(m.diagramId) && isStrArray(m.fqns);
      case 'diagram/removeElement':
        return isStr(m.diagramId) && isStr(m.fqn);
      case 'export/mermaid':
        return m.target === 'clipboard' || m.target === 'file';
      case 'export/file':
        return isStr(m.requestId) && (m.format === 'svg' || m.format === 'png') && isStr(m.dataBase64);
      case 'compare/navigate':
        return isScope(m.scope);
      case 'log':
        return (m.level === 'info' || m.level === 'warn' || m.level === 'error') && isStr(m.message) && isOptStr(m.stack);
      default:
        return false;
    }
  })();
  return ok ? (m as unknown as ToExtension) : undefined;
}

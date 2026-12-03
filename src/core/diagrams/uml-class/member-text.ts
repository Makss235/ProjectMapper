// FR-B1.2 — text of member rows (also used by the inspector and the Mermaid export).
import type { IRElement, Param } from '../../../shared/ir';

export const MAX_DEFAULT_LENGTH = 12;

function paramText(p: Param, shortDefaults: boolean): string {
  const prefix = p.kind === 'varargs' ? '*' : p.kind === 'kwargs' ? '**' : '';
  const type = p.type !== undefined ? p.name ? `: ${p.type}` : p.type : '';
  let def = '';
  if (p.default !== undefined) def = `=${shortDefaults && p.default.length > MAX_DEFAULT_LENGTH ? '…' : p.default}`;
  return `${prefix}${p.name}${type}${def}`;
}

/** Parameter list with `/` and `*` separators: `a, /, b, *, c`. */
export function paramsText(params: readonly Param[], shortDefaults = true): string {
  const parts: string[] = [];
  const hasVarargs = params.some((p) => p.kind === 'varargs');
  let keywordMarker = false;
  params.forEach((p, i) => {
    if (p.kind === 'keyword-only' && !hasVarargs && !keywordMarker) {
      parts.push('*');
      keywordMarker = true;
    }
    parts.push(paramText(p, shortDefaults));
    if (p.kind === 'positional-only' && params[i + 1]?.kind !== 'positional-only') parts.push('/');
  });
  return parts.join(', ');
}

/** `name(p1, p2: T, p3=…) → R` */
export function signatureText(el: IRElement, shortDefaults = true): string {
  const ret = el.returnType !== undefined ? ` → ${el.returnType}` : '';
  return `${el.name}(${paramsText(el.params ?? [], shortDefaults)})${el.nativeQualifiers ? ` ${el.nativeQualifiers}` : ''}${ret}`;
}

/** `name: T` (no type → just the name). */
export function fieldText(el: IRElement): string {
  return el.type !== undefined ? `${el.name}: ${el.type}` : el.name;
}

export function visibilitySymbol(v: IRElement['visibility']): '+' | '#' | '-' {
  return v === 'private' ? '-' : v === 'protected' ? '#' : '+';
}

export function isDunder(name: string): boolean {
  return name.length > 4 && name.startsWith('__') && name.endsWith('__');
}

export function firstLine(s: string | undefined): string | undefined {
  return s?.split('\n').find((l) => l.trim() !== '')?.trim();
}

// FR-C1.3 — Python identifiers, keywords and naming conventions.
export const PYTHON_KEYWORDS: ReadonlySet<string> = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else',
  'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise',
  'return', 'try', 'while', 'with', 'yield',
]);

export const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CAP_WORDS = /^_*[A-Z][A-Za-z0-9]*$/;
const SNAKE_CASE = /^_*[a-z][a-z0-9_]*$/;

export function isIdentifier(name: string): boolean {
  return IDENTIFIER.test(name);
}

export function isKeyword(name: string): boolean {
  return PYTHON_KEYWORDS.has(name);
}

export function isCapWords(name: string): boolean {
  return CAP_WORDS.test(name);
}

export function isSnakeCase(name: string): boolean {
  return (name.startsWith('__') && name.endsWith('__')) || SNAKE_CASE.test(name);
}

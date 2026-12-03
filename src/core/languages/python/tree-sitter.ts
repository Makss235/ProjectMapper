import { createParser } from '../tree-sitter';
export { RUNTIME_WASM } from '../tree-sitter';

export const PYTHON_WASM = 'tree-sitter-python.wasm';

export function createPythonParser(wasmDir: string): ReturnType<typeof createParser> {
  return createParser(wasmDir, PYTHON_WASM);
}

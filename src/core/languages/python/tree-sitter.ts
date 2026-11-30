// T-1.1 — web-tree-sitter runtime + Python grammar. `wasmDir` contains `tree-sitter.wasm`
// (web-tree-sitter runtime, renamed by esbuild.mjs) and `tree-sitter-python.wasm`.
import { Language, Parser } from 'web-tree-sitter';

export const RUNTIME_WASM = 'tree-sitter.wasm';
export const PYTHON_WASM = 'tree-sitter-python.wasm';

let runtimeInit: Promise<void> | undefined;
let runtimeDir: string | undefined;
const languages = new Map<string, Promise<Language>>();

function join(dir: string, file: string): string {
  return /[\\/]$/.test(dir) ? `${dir}${file}` : `${dir}/${file}`;
}

/** Initializes the runtime once per process (the runtime is a singleton in web-tree-sitter). */
function initRuntime(wasmDir: string): Promise<void> {
  if (!runtimeInit) {
    runtimeDir = wasmDir;
    runtimeInit = Parser.init({
      locateFile: (name: string) => join(wasmDir, name.endsWith('.wasm') ? RUNTIME_WASM : name),
    }).catch((err: unknown) => {
      runtimeInit = undefined;
      throw err;
    });
  }
  return runtimeInit;
}

/** Creates a Python parser. Throws if the wasm files cannot be loaded. */
export async function createPythonParser(wasmDir: string): Promise<Parser> {
  await initRuntime(runtimeDir ?? wasmDir);
  const path = join(wasmDir, PYTHON_WASM);
  let lang = languages.get(path);
  if (!lang) {
    lang = Language.load(path);
    languages.set(path, lang);
    lang.catch(() => languages.delete(path));
  }
  const parser = new Parser();
  parser.setLanguage(await lang);
  return parser;
}

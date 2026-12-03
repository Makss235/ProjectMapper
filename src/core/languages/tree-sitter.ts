import { Language, Parser } from 'web-tree-sitter';

export const RUNTIME_WASM = 'tree-sitter.wasm';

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

export async function createParser(wasmDir: string, grammar: string): Promise<Parser> {
  await initRuntime(runtimeDir ?? wasmDir);
  const path = join(wasmDir, grammar);
  let lang = languages.get(path);
  if (!lang) {
    lang = Language.load(path);
    languages.set(path, lang);
    lang.catch(() => languages.delete(path));
  }
  const language = await lang;
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}

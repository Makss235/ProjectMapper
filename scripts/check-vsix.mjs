// T-1.1: checks the packaged .vsix — required files are present, and the packaged tree-sitter wasm
// files load and parse Python with the CommonJS build of web-tree-sitter that dist/extension.js uses.
//   node scripts/check-vsix.mjs [project-mapper.vsix]
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vsix = process.argv[2] ?? join(root, 'project-mapper.vsix');
const REQUIRED = [
  'extension/package.json',
  'extension/dist/extension.js',
  'extension/dist/webview/webview.js',
  'extension/media/icon-dark.svg',
  'extension/media/icon-light.svg',
  'extension/dist/wasm/tree-sitter.wasm',
  'extension/dist/wasm/tree-sitter-python.wasm',
  'extension/dist/wasm/tree-sitter-c.wasm',
  'extension/dist/wasm/tree-sitter-cpp.wasm',
  'extension/dist/wasm/tree-sitter-c.LICENSE',
  'extension/dist/wasm/tree-sitter-cpp.LICENSE',
  'extension/schemas/manifest.schema.json',
  'extension/l10n/bundle.l10n.ru.json',
];

/** Minimal ZIP reader (central directory; stored and deflated entries). */
function readZip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, () => {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + compSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`unsupported compression ${method} for ${name}`);
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

const entries = readZip(readFileSync(vsix));
const missing = REQUIRED.filter((f) => !entries.has(f));
if (missing.length > 0) {
  console.error(`✘ ${vsix}: missing ${missing.join(', ')}`);
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'pm-vsix-'));
try {
  const examples = {
    python: ['class A(B):\n    def f(self) -> None:\n        pass\n', 'class_definition'],
    c: ['struct A { int x; };\n', 'struct_specifier'],
    cpp: ['namespace demo { class A : public B { int f() const; }; }\n', 'namespace_definition'],
  };
  for (const name of ['tree-sitter.wasm', ...Object.keys(examples).map((lang) => `tree-sitter-${lang}.wasm`)]) {
    writeFileSync(join(dir, name), entries.get(`extension/dist/wasm/${name}`)());
  }
  const require = createRequire(join(root, 'package.json'));
  const { Parser, Language } = require('web-tree-sitter');
  await Parser.init({ locateFile: () => join(dir, 'tree-sitter.wasm') });
  const parser = new Parser();
  for (const [lang, [source, expected]] of Object.entries(examples)) {
    parser.setLanguage(await Language.load(join(dir, `tree-sitter-${lang}.wasm`)));
    const tree = parser.parse(source);
    const ok = tree?.rootNode.firstNamedChild?.type === expected && !tree.rootNode.hasError;
    if (!ok) throw new Error(`unexpected ${lang} parse result: ${tree?.rootNode.toString()}`);
    tree.delete();
  }
  parser.delete();
  console.log(`✔ ${vsix}: ${entries.size} files, packaged grammars parse Python, C and C++`);
} catch (err) {
  console.error(`✘ ${vsix}: packaged tree-sitter does not work:`, err);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// NFR-11: all user-visible strings are localized (en, ru).
//  1. Every %key% in package.json exists in package.nls.json and package.nls.ru.json (and the two match).
//  2. Every static t('…') key used in src/** has a Russian translation in l10n/bundle.l10n.ru.json
//     (plus l10n/pending/*.json, which are merged by scripts/l10n-merge.mjs).
//  3. Every plural noun (PluralName in src/shared/protocol.ts) has all Russian plural categories.
//  4. Placeholders {0}, {1}… of a key and its translation match.
// Exit code 1 if any error is found. Unused translations are reported as warnings.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
const readJson = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

// ── 1. package.json ↔ package.nls*.json ────────────────────────────────────
const pkg = readJson('package.json');
const nlsRefs = new Set();
(function walk(v) {
  if (typeof v === 'string') {
    const m = /^%([^%]+)%$/.exec(v);
    if (m) nlsRefs.add(m[1]);
  } else if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === 'object') Object.values(v).forEach(walk);
})(pkg);
const nlsEn = readJson('package.nls.json');
const nlsRu = readJson('package.nls.ru.json');
for (const k of nlsRefs) {
  if (!(k in nlsEn)) errors.push(`package.nls.json: missing key "${k}"`);
  if (!(k in nlsRu)) errors.push(`package.nls.ru.json: missing key "${k}"`);
}
for (const k of Object.keys(nlsEn)) {
  if (!(k in nlsRu)) errors.push(`package.nls.ru.json: missing key "${k}" (present in package.nls.json)`);
  if (!nlsRefs.has(k)) warnings.push(`package.nls.json: key "${k}" is not used in package.json`);
  if (typeof nlsEn[k] !== 'string' || nlsEn[k].trim() === '') errors.push(`package.nls.json: empty value for "${k}"`);
}
for (const k of Object.keys(nlsRu)) {
  if (!(k in nlsEn)) errors.push(`package.nls.ru.json: extra key "${k}"`);
  if (typeof nlsRu[k] !== 'string' || nlsRu[k].trim() === '') errors.push(`package.nls.ru.json: empty value for "${k}"`);
}

// ── 2. t('…') keys in sources ──────────────────────────────────────────────
function listSources(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSources(full));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

function unescapeJs(body, quote) {
  let s = body;
  if (quote === "'") s = s.replace(/\\'/g, "'").replace(/(^|[^\\])"/g, '$1\\"');
  if (quote === '`') s = s.replace(/\\`/g, '`').replace(/(^|[^\\])"/g, '$1\\"');
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return body;
  }
}

const usedKeys = new Map(); // key -> "file:line"
const callRe = /(?<![\w$])t\(\s*(['"`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
for (const file of listSources(join(root, 'src'))) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(callRe)) {
    const [, quote, body] = m;
    const line = text.slice(0, m.index).split('\n').length;
    const where = `${relative(root, file).replace(/\\/g, '/')}:${line}`;
    if (quote === '`' && body.includes('${')) {
      errors.push(`${where}: dynamic l10n key (template literal with \${…}) — use a static string with {0} placeholders`);
      continue;
    }
    const key = unescapeJs(body, quote);
    if (!usedKeys.has(key)) usedKeys.set(key, where);
  }
}

// ── 3. plural keys ─────────────────────────────────────────────────────────
const protocolSrc = readFileSync(join(root, 'src/shared/protocol.ts'), 'utf8');
const pluralMatch = /export type PluralName\s*=([^;]+);/.exec(protocolSrc);
const pluralNames = pluralMatch ? [...pluralMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [];
if (!pluralMatch) errors.push('src/shared/protocol.ts: PluralName type not found');
const ruCategories = new Intl.PluralRules('ru').resolvedOptions().pluralCategories;
const pluralKeys = new Set();
for (const name of pluralNames) for (const c of ruCategories) pluralKeys.add(`plural.${name}.${c}`);

// ── 4. bundle ──────────────────────────────────────────────────────────────
const bundle = readJson('l10n/bundle.l10n.ru.json');
const pendingDir = join(root, 'l10n/pending');
if (existsSync(pendingDir)) {
  for (const name of readdirSync(pendingDir).filter((n) => n.endsWith('.json'))) {
    Object.assign(bundle, JSON.parse(readFileSync(join(pendingDir, name), 'utf8')));
  }
}
const placeholders = (s) => [...s.matchAll(/\{(\d+)\}/g)].map((x) => x[1]).sort().join(',');
for (const [key, where] of usedKeys) {
  if (!(key in bundle)) {
    errors.push(`${where}: no Russian translation for ${JSON.stringify(key)} in l10n/bundle.l10n.ru.json`);
  } else if (placeholders(key) !== placeholders(bundle[key])) {
    errors.push(`l10n/bundle.l10n.ru.json: placeholders differ for ${JSON.stringify(key)}`);
  }
}
for (const key of pluralKeys) {
  if (!(key in bundle)) errors.push(`l10n/bundle.l10n.ru.json: missing plural form "${key}"`);
}
for (const [key, value] of Object.entries(bundle)) {
  if (typeof value !== 'string' || value.trim() === '') errors.push(`l10n/bundle.l10n.ru.json: empty translation for ${JSON.stringify(key)}`);
  if (!usedKeys.has(key) && !pluralKeys.has(key)) warnings.push(`l10n/bundle.l10n.ru.json: unused key ${JSON.stringify(key)}`);
}

for (const w of warnings) console.warn(`warning: ${w}`);
for (const e of errors) console.error(`error: ${e}`);
console.log(`l10n check: ${usedKeys.size} source keys, ${nlsRefs.size} manifest keys, ${pluralKeys.size} plural keys; ${errors.length} errors, ${warnings.length} warnings`);
process.exit(errors.length > 0 ? 1 : 0);

// Harness: plays the extension side of the webview protocol in the browser with the real core
// (model builder, search, details) over a precomputed IR. Used for visual checks with Playwright.
import { buildDetails } from '../../src/core/diagrams/details';
import { UmlClassDiagramType } from '../../src/core/diagrams/uml-class';
import { normalizeScope, projectScope } from '../../src/core/diagrams/uml-class/levels';
import type { ProjectIRJson } from '../../src/core/ir/serialize';
import { englishLocalizer } from '../../src/core/l10n';
import { SearchIndex } from '../../src/core/search/search-index';
import { irDiff, marksForA, marksForB, summarize } from '../../src/core/git/ir-diff';
import { DraftManagerImpl } from '../../src/core/draft/draft-manager';
import { overlaidIr } from '../../src/core/draft/overlay';
import { validateOp } from '../../src/core/languages/python/validate';
import type { DiagramModel, Positions, Scope } from '../../src/shared/diagram-model';
import type { IRElement, ProjectIR } from '../../src/shared/ir';
import { PROTOCOL_VERSION, type ToExtension, type ToWebview } from '../../src/shared/protocol';

declare global {
  interface Window {
    __pm: { sent: ToExtension[]; received: ToWebview[]; model?: DiagramModel; send(m: ToWebview): void; ir: ProjectIR; positions: Record<string, Positions>; uml: UmlClassDiagramType; draft: DraftManagerImpl };
    acquireVsCodeApi(): unknown;
    PM_IR: ProjectIRJson;
    PM_STRINGS?: Record<string, string>;
    PM_LOCALE?: string;
  }
}

const json = window.PM_IR;
const ir: ProjectIR = {
  version: 1, language: json.language, sourceRoots: json.sourceRoots,
  elements: new Map(json.elements.map((e) => [e.id, e])),
  children: new Map(Object.entries(json.children)),
  relations: json.relations, diagnostics: json.diagnostics,
};
const uml = new UmlClassDiagramType(englishLocalizer);
const search = new SearchIndex();
search.rebuild(ir);
const positions: Record<string, Positions> = {};
const notes = new Map<string, string>();
const draft = new DraftManagerImpl(undefined, { validate: (op, i, d) => validateOp(op, i, d, { l10n: englishLocalizer, paramsParse: () => true }), l10n: englishLocalizer });
let current: Scope | undefined;
const build = (s: Scope): DiagramModel => uml.buildModel(ir, s, opts, draft.draft.ops.length > 0 ? { overlay: draft.overlay(ir) } : {});
draft.onDidChange(() => {
  if (current) send({ type: 'diagram/update', model: build(current) });
  const conflicts = draft.conflicts(ir).length;
  send({ type: 'draft/state', count: draft.draft.ops.length, conflicts, canApply: draft.draft.ops.length > 0 && conflicts === 0 });
});
let state: unknown = {};
const opts = { showDunderMethods: false, showExternalBases: false, showDependencies: false, plural: (n: number, f: 'classes' | 'modules' | 'functions') => englishLocalizer.plural(n, f) };

function send(m: ToWebview): void {
  window.__pm.received.push(m);
  if (m.type === 'diagram/show' || m.type === 'diagram/update') window.__pm.model = m.model;
  window.postMessage(m, '*');
}

function show(scope: Scope, focus?: FQNLike): void {
  const s = normalizeScope(ir, scope, focus);
  current = s;
  const model = build(s);
  send(focus ? { type: 'diagram/show', model, positions: positions[model.scopeKey] ?? {}, focus, resetViewport: true } : { type: 'diagram/show', model, positions: positions[model.scopeKey] ?? {}, resetViewport: true });
}
type FQNLike = string;

// Compare mode (?compare): side A = the IR with SessionRedirectMixin removed and Session.send's
// body changed; side B = the IR plus a new method Session.ping.
const isCompare = location.search.includes('compare');
if (isCompare) document.body.dataset.panel = 'compare';
function compareIrs(): { a: ProjectIR; b: ProjectIR } {
  const a: ProjectIR = { ...ir, elements: new Map(ir.elements), children: new Map(ir.children) };
  const send = a.elements.get('requests.sessions.Session.send');
  if (send) a.elements.set(send.id, { ...send, bodyHash: 'changed' });
  const b: ProjectIR = { ...ir, elements: new Map(ir.elements), children: new Map([...ir.children].map(([k, v]) => [k, [...v]])) };
  const base: IRElement = send ?? [...ir.elements.values()][0];
  const ping: IRElement = { ...base, id: 'requests.sessions.Session.ping', name: 'ping', status: 'stub', params: [] };
  b.elements.set(ping.id, ping);
  b.children.get('requests.sessions.Session')?.push(ping.id);
  b.elements.delete('requests.sessions.SessionRedirectMixin');
  for (const [k] of [...b.elements]) if (k.startsWith('requests.sessions.SessionRedirectMixin.')) b.elements.delete(k);
  b.children.set('requests.sessions', (b.children.get('requests.sessions') ?? []).filter((x) => x !== 'requests.sessions.SessionRedirectMixin'));
  b.relations = b.relations.filter((r) => !r.to.includes('SessionRedirectMixin') && !r.from.includes('SessionRedirectMixin'));
  return { a, b };
}
function compareShow(scope: Scope): void {
  const { a, b } = compareIrs();
  const d = irDiff(a, b);
  const left = uml.buildModel(a, normalizeScope(a, scope), opts, { git: marksForA(d) });
  const right = uml.buildModel(b, normalizeScope(b, scope), opts, { git: marksForB(d) });
  send({ type: 'compare/show', left, right, positions: {}, leftLabel: 'v2.31.0', rightLabel: 'Working copy', summary: summarize(d, b, a) });
}

function handle(m: ToExtension): void {
  window.__pm.sent.push(m);
  if (isCompare && m.type === 'ready') {
    send({ type: 'init', protocol: PROTOCOL_VERSION, settings: { semanticZoom: false, stubColor: 'orange', exportLightTheme: true, readOnly: true }, strings: window.PM_STRINGS ?? {}, locale: 'en' });
    compareShow({ kind: 'module', fqn: 'requests.sessions' });
    return;
  }
  if (m.type === 'compare/navigate') {
    compareShow(m.scope);
    return;
  }
  switch (m.type) {
    case 'ready':
      send({ type: 'init', protocol: PROTOCOL_VERSION, settings: { semanticZoom: true, stubColor: 'orange', exportLightTheme: true, readOnly: false }, strings: window.PM_STRINGS ?? {}, locale: window.PM_LOCALE ?? 'en' });
      show(projectScope(ir));
      break;
    case 'navigate':
      show(m.scope, m.focus);
      break;
    case 'select': {
      const model = window.__pm.model;
      const target = m.fqn ?? (model && 'fqn' in model.scope ? model.scope.fqn : undefined);
      const dir = draft.draft.ops.length > 0 ? overlaidIr(ir, draft.overlay(ir)) : ir;
      send({ type: 'details', details: target ? buildDetails(dir, target, englishLocalizer, { notes }) : null });
      break;
    }
    case 'search':
      send({ type: 'search/results', requestId: m.requestId, hits: search.search(m.query) });
      break;
    case 'positions/save':
      positions[m.scopeKey] = m.positions;
      break;
    case 'draft/add':
      send({ type: 'draft/validation', requestId: m.requestId, result: draft.add(m.op, ir) });
      break;
    case 'draft/undo':
      draft.undo();
      break;
    case 'draft/redo':
      draft.redo();
      break;
    case 'draft/remove':
      draft.remove(m.opId);
      break;
    case 'draft/discardAll':
      draft.discardAll();
      break;
    case 'note/save':
      if (m.text.trim() === '') notes.delete(m.fqn);
      else notes.set(m.fqn, m.text);
      send({ type: 'details', details: buildDetails(ir, m.fqn, englishLocalizer, { notes }) });
      break;
    case 'positions/reset':
      delete positions[m.scopeKey];
      break;
    default:
      break;
  }
}

window.__pm = { sent: [], received: [], send, ir, positions, uml, draft };
window.acquireVsCodeApi = () => ({
  postMessage: (m: ToExtension) => setTimeout(() => handle(m), 0),
  getState: () => state,
  setState: (s: unknown) => { state = s; },
});

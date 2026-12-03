// FR-B1.2 — UML class diagram models for the levels package / module / class / custom / selection.
// Node composition lives here (ARCH-04); coordinates are computed in the webview.
import type { ChipView, DiagramEdge, DiagramModel, DiagramNode, MemberRow, Scope } from '../../../shared/diagram-model';
import { ROOT_FQN, type FQN, type IRElement, type IRRelation, type ProjectIR, type RelationKind } from '../../../shared/ir';
import type { Localizer } from '../../l10n';
import { moduleFileName, sourceLanguage } from '../../languages/files';
import type { BuildContext, ViewOptions } from '../diagram-type';
import { moduleOf, projectScope, scopeKey } from './levels';
import { fieldText, firstLine, isDunder, signatureText, visibilitySymbol } from './member-text';

/** Cards show at most 8 chips + «N more» (§7.3); the model carries all chips so N is known. */
export const MAX_CHIPS = 8;
const CLASS_RELATIONS: ReadonlySet<RelationKind> = new Set(['inheritance', 'realization', 'association', 'dependency']);

type IR = Readonly<ProjectIR>;

const isClassLike = (el: IRElement | undefined): el is IRElement & { kind: 'class' | 'interface' } => el !== undefined && (el.kind === 'class' || el.kind === 'interface');

function children(ir: IR, fqn: FQN): IRElement[] {
  return (ir.children.get(fqn) ?? []).map((id) => ir.elements.get(id)).filter((e): e is IRElement => e !== undefined);
}

function byName(a: IRElement, b: IRElement): number {
  return a.name.localeCompare(b.name);
}

export function nodeLabel(el: IRElement): string {
  return el.kind === 'module' ? moduleFileName(el) : el.name;
}

/** Classes of a module incl. nested ones (Outer.Inner), in file order. */
function classesOf(ir: IR, moduleFqn: FQN): IRElement[] {
  const out: IRElement[] = [];
  const visit = (fqn: FQN): void => {
    for (const k of children(ir, fqn)) {
      if (isClassLike(k)) {
        out.push(k);
        visit(k.id);
      }
    }
  };
  for (const k of children(ir, moduleFqn)) {
    if (isClassLike(k) && k.location.file === ir.elements.get(moduleFqn)?.location.file) {
      out.push(k);
      visit(k.id);
    }
  }
  return out;
}

export class UmlModelBuilder {
  constructor(
    private readonly ir: IR,
    private readonly opts: ViewOptions,
    private readonly ctx: BuildContext,
    private readonly l10n: Localizer,
  ) {}

  build(scope: Scope): DiagramModel {
    const base = { diagramType: 'uml-class' as const, scope, scopeKey: scopeKey(scope), irVersion: this.ir.version };
    const editable = (ids: readonly FQN[]): boolean => this.ir.language === 'python' || this.ir.language === 'mixed' && ids.length > 0 && ids.every((id) => {
      const el = this.ir.elements.get(id);
      return !!el && sourceLanguage(el.location.file) === 'python';
    });
    switch (scope.kind) {
      case 'package':
        return { ...base, level: 'package', ...this.packageLevel(scope.fqn), breadcrumbs: this.breadcrumbs(scope), editable: false };
      case 'module':
        return { ...base, level: 'module', ...this.moduleLevel(scope.fqn), breadcrumbs: this.breadcrumbs(scope), editable: editable([scope.fqn]) };
      case 'class':
        return { ...base, level: 'class', ...this.classLevel(scope.fqn), breadcrumbs: this.breadcrumbs(scope), editable: editable([scope.fqn]) };
      case 'custom': {
        const d = this.ctx.customDiagram;
        const title = d?.title ?? scope.diagramId;
        return {
          ...base, level: 'custom', title, ...this.elementsLevel(d?.elements ?? []), editable: editable(d?.elements ?? []),
          breadcrumbs: [{ label: this.l10n.t('Diagrams'), scope }, { label: title, scope }],
        };
      }
      case 'selection': {
        const title = this.l10n.t('Selected elements');
        return { ...base, level: 'selection', title, ...this.elementsLevel(scope.fqns), editable: editable(scope.fqns), breadcrumbs: [{ label: title, scope }] };
      }
    }
  }

  // ── breadcrumbs ──────────────────────────────────────────────────────────

  private breadcrumbs(scope: Scope): DiagramModel['breadcrumbs'] {
    if (scope.kind !== 'package' && scope.kind !== 'module' && scope.kind !== 'class') return [];
    const project = projectScope(this.ir);
    const chain: DiagramModel['breadcrumbs'] = [];
    for (let fqn: FQN | undefined = scope.fqn; fqn !== undefined && fqn !== ROOT_FQN;) {
      const el = this.ir.elements.get(fqn);
      if (!el) break;
      const s: Scope = isClassLike(el) ? { kind: 'class', fqn } : el.kind === 'module' ? { kind: 'module', fqn } : el.kind === 'package' ? { kind: 'package', fqn } : { kind: 'module', fqn };
      if (el.kind !== 'field' && el.kind !== 'method' && el.kind !== 'function') chain.unshift({ label: nodeLabel(el), scope: s });
      if (project.kind === 'package' && fqn === project.fqn) break;
      fqn = el.parent;
    }
    if (project.kind === 'package' && project.fqn === ROOT_FQN) chain.unshift({ label: this.l10n.t('Project'), scope: project });
    return chain;
  }

  // ── package level ────────────────────────────────────────────────────────

  private packageLevel(fqn: FQN): Pick<DiagramModel, 'title' | 'nodes' | 'edges'> {
    const kids = children(this.ir, fqn).filter((k) => k.kind === 'package' || k.kind === 'module');
    const packages = kids.filter((k) => k.kind === 'package').sort(byName);
    const modules = kids.filter((k) => k.kind === 'module').sort(byName);
    const nodes: DiagramNode[] = [];
    for (const p of packages) {
      const subs = children(this.ir, p.id).filter((k) => k.kind === 'module' || k.kind === 'package')
        .sort((a, b) => (a.kind === b.kind ? byName(a, b) : a.kind === 'package' ? -1 : 1));
      const moduleCount = subs.filter((k) => k.kind === 'module').length;
      nodes.push({
        ...this.nodeBase(p, 'package'),
        subtitle: this.opts.plural(moduleCount, 'modules'),
        chips: subs.map((m) => this.chip(m)),
        navigable: true,
      });
    }
    for (const m of modules) {
      const classes = classesOf(this.ir, m.id).filter((c) => c.parent === m.id);
      nodes.push({
        ...this.nodeBase(m, 'module'),
        subtitle: this.opts.plural(classes.length, 'classes'),
        chips: classes.map((c) => this.chip(c)),
        navigable: true,
        ...(m.hasSyntaxError ? { hasSyntaxError: true } : {}),
      });
    }
    // Imports between children; deeper modules are aggregated to the child that contains them.
    const childIds = new Set(nodes.map((n) => n.id));
    const childOf = (target: FQN): FQN | undefined => {
      for (let cur: FQN | undefined = target; cur !== undefined; cur = this.ir.elements.get(cur)?.parent) {
        if (childIds.has(cur)) return cur;
        if (cur === fqn) return undefined;
      }
      return undefined;
    };
    const weights = new Map<string, { source: FQN; target: FQN; weight: number }>();
    for (const r of this.ir.relations) {
      if (r.kind !== 'import') continue;
      const s = childOf(r.from);
      const t = childOf(r.to);
      if (s === undefined || t === undefined || s === t) continue;
      const id = `import:${s}->${t}`;
      const e = weights.get(id);
      if (e) e.weight += r.count ?? 1;
      else weights.set(id, { source: s, target: t, weight: r.count ?? 1 });
    }
    const edges: DiagramEdge[] = [...weights].map(([id, e]) => ({ id, kind: 'import', source: e.source, target: e.target, weight: e.weight }));
    const el = this.ir.elements.get(fqn);
    return { title: el ? nodeLabel(el) : this.l10n.t('Project'), nodes, edges: sortById(edges) };
  }

  // ── module level ─────────────────────────────────────────────────────────

  private moduleLevel(fqn: FQN): Pick<DiagramModel, 'title' | 'nodes' | 'edges'> {
    const mod = this.ir.elements.get(fqn);
    const classes = classesOf(this.ir, fqn);
    const nodes: DiagramNode[] = classes.map((c) => this.classNode(c, true));
    const functions = children(this.ir, fqn).filter((k) => k.kind === 'function' && k.location.file === mod?.location.file);
    if (functions.length > 0 && mod) {
      nodes.push({
        id: `${fqn}#functions`,
        fqn,
        kind: 'module-functions',
        label: nodeLabel(mod),
        subtitle: this.opts.plural(functions.length, 'functions'),
        stereotype: 'module',
        status: mod.status,
        ...(mod.progress ? { progress: mod.progress } : {}),
        members: functions.map((f) => this.memberRow(f)),
        navigable: false,
      });
    }
    const inScope = new Set(classes.map((c) => c.id));
    const edges = this.classEdges((r) => inScope.has(r.from) || inScope.has(r.to), nodes, inScope);
    return { title: mod ? nodeLabel(mod) : fqn, nodes, edges };
  }

  // ── class level ──────────────────────────────────────────────────────────

  private classLevel(fqn: FQN): Pick<DiagramModel, 'title' | 'nodes' | 'edges'> {
    const cls = this.ir.elements.get(fqn);
    if (!isClassLike(cls)) return { title: fqn, nodes: [], edges: [] };
    const nodes: DiagramNode[] = [this.classNode(cls, true)];
    const neighbour = (r: IRRelation): boolean => {
      if (r.kind === 'dependency' && !this.opts.showDependencies) return false;
      if (r.from === fqn) return r.kind === 'inheritance' || r.kind === 'realization' || r.kind === 'association' || r.kind === 'dependency';
      if (r.to === fqn) return r.kind === 'inheritance' || r.kind === 'realization';
      return false;
    };
    const edges = this.classEdges(neighbour, nodes, new Set([fqn]));
    return { title: cls.name, nodes, edges };
  }

  // ── custom / selection ───────────────────────────────────────────────────

  private elementsLevel(fqns: readonly FQN[]): Pick<DiagramModel, 'nodes' | 'edges'> {
    const nodes: DiagramNode[] = [];
    const present = new Set<FQN>();
    for (const fqn of [...new Set(fqns)]) {
      const el = this.ir.elements.get(fqn);
      if (!el) {
        const name = fqn.slice(fqn.lastIndexOf('.') + 1);
        nodes.push({ id: `missing:${fqn}`, fqn, kind: 'missing', label: name, subtitle: fqn, status: 'none', navigable: false });
        continue;
      }
      if (present.has(el.id)) continue;
      if (isClassLike(el)) nodes.push(this.classNode(el, true));
      else if (el.kind === 'module' || el.kind === 'package') {
        const classes = classesOf(this.ir, el.id).filter((c) => c.parent === el.id);
        nodes.push({ ...this.nodeBase(el, el.kind), subtitle: this.opts.plural(classes.length, 'classes'), chips: classes.map((c) => this.chip(c)), navigable: true });
      } else {
        // A member: show its owner class (or module).
        const owner = el.parent !== undefined ? this.ir.elements.get(el.parent) : undefined;
        if (isClassLike(owner) && !present.has(owner.id)) {
          nodes.push(this.classNode(owner, true));
          present.add(owner.id);
        }
        continue;
      }
      present.add(el.id);
    }
    const edges: DiagramEdge[] = [];
    for (const r of this.ir.relations) {
      if (!present.has(r.from) || !present.has(r.to) || r.from === r.to) continue;
      if (r.kind === 'dependency' && !this.opts.showDependencies) continue;
      edges.push(this.edge(r));
    }
    return { nodes, edges: sortById(edges) };
  }

  // ── nodes and edges ──────────────────────────────────────────────────────

  /**
   * Edges of class-level relations accepted by `accept`; the other end gets an `external` node if
   * it is not shown yet (FR-B1.2). External bases become nodes only with `showExternalBases`.
   */
  private classEdges(accept: (r: IRRelation) => boolean, nodes: DiagramNode[], owners: ReadonlySet<FQN>): DiagramEdge[] {
    const shown = new Set(nodes.map((n) => n.id));
    const edges: DiagramEdge[] = [];
    for (const r of this.ir.relations) {
      if (!CLASS_RELATIONS.has(r.kind) || !accept(r)) continue;
      if (r.kind === 'dependency' && !this.opts.showDependencies) continue;
      for (const end of [r.from, r.to]) {
        if (shown.has(end)) continue;
        const el = this.ir.elements.get(end);
        if (!isClassLike(el)) continue;
        nodes.push(this.externalNode(el));
        shown.add(end);
      }
      if (shown.has(r.from) && shown.has(r.to)) edges.push(this.edge(r));
    }
    if (this.opts.showExternalBases) {
      for (const fqn of owners) {
        for (const text of this.ir.elements.get(fqn)?.externalBases ?? []) {
          const id = `ext:${text}`;
          if (!shown.has(id)) {
            nodes.push({ id, kind: 'external', label: text, status: 'none', navigable: false });
            shown.add(id);
          }
          edges.push({ id: `inheritance:${fqn}->${id}`, kind: 'inheritance', source: fqn, target: id });
        }
      }
    }
    return sortById(edges);
  }

  private edge(r: IRRelation): DiagramEdge {
    const e: DiagramEdge = { id: r.id, source: r.from, target: r.to, kind: r.kind };
    if (r.via !== undefined) e.label = r.via;
    if (r.multiplicity !== undefined) e.multiplicity = r.multiplicity;
    if (r.count !== undefined) e.weight = r.count;
    const git = this.ctx.git;
    if (git) {
      const mark = git.get(r.from) === 'added' || git.get(r.to) === 'added' ? 'added' : undefined;
      if (mark) e.git = mark;
    }
    return e;
  }

  private nodeBase(el: IRElement, kind: DiagramNode['kind']): DiagramNode {
    const n: DiagramNode = { id: el.id, fqn: el.id, kind, label: nodeLabel(el), status: el.status, navigable: false };
    if (el.progress) n.progress = el.progress;
    const tip = firstLine(el.description);
    if (tip) n.tooltip = tip;
    if (this.ctx.notes?.has(el.id)) n.hasNote = true;
    const git = this.ctx.git?.get(el.id);
    if (git) n.git = git;
    return n;
  }

  private chip(el: IRElement): ChipView {
    const c: ChipView = { id: el.id, label: nodeLabel(el), status: el.status };
    const git = this.ctx.git?.get(el.id);
    if (git) c.git = git;
    return c;
  }

  private classNode(cls: IRElement, withMembers: boolean): DiagramNode {
    const n = this.nodeBase(cls, cls.kind === 'interface' ? 'interface' : 'class');
    n.navigable = true;
    const python = sourceLanguage(cls.location.file) === 'python';
    const mod = moduleOf(this.ir, cls.id);
    if (python && cls.parent !== undefined && isClassLike(this.ir.elements.get(cls.parent))) {
      n.label = cls.id.slice((mod ?? '').length + 1);
    }
    if (cls.kind === 'interface') n.stereotype = 'interface';
    else if (cls.modifiers.abstract) n.stereotype = 'abstract';
    else if (cls.modifiers.dataclass) n.stereotype = 'dataclass';
    else if (cls.nativeKind) n.stereotype = cls.nativeKind;
    if (cls.externalBases && cls.externalBases.length > 0) n.externalBases = [...cls.externalBases];
    if (mod !== undefined) n.subtitle = python ? mod : cls.location.file;
    if (withMembers) n.members = this.members(cls);
    return n;
  }

  private externalNode(cls: IRElement): DiagramNode {
    const n = this.nodeBase(cls, 'external');
    n.navigable = true;
    const mod = moduleOf(this.ir, cls.id);
    if (mod !== undefined) n.subtitle = sourceLanguage(cls.location.file) === 'python' ? mod : cls.location.file;
    if (cls.kind === 'interface') n.stereotype = 'interface';
    else if (cls.nativeKind) n.stereotype = cls.nativeKind;
    return n;
  }

  /** Fields (class level first, then instance), then methods; dunders hidden except `__init__`. */
  private members(cls: IRElement): MemberRow[] {
    const kids = children(this.ir, cls.id);
    const visible = (el: IRElement): boolean => this.opts.showDunderMethods || el.name === '__init__' || !isDunder(el.name);
    const fields = kids.filter((k) => k.kind === 'field' && visible(k));
    const classFields = fields.filter((f) => f.fieldScope !== 'instance');
    const instanceFields = fields.filter((f) => f.fieldScope === 'instance');
    const methods = kids.filter((k) => k.kind === 'method' && visible(k));
    return [...classFields, ...instanceFields, ...methods].map((m) => this.memberRow(m));
  }

  private memberRow(el: IRElement): MemberRow {
    const isField = el.kind === 'field';
    const row: MemberRow = {
      id: el.id,
      section: isField ? 'field' : 'method',
      visibility: visibilitySymbol(el.visibility),
      text: isField ? fieldText(el) : signatureText(el),
      status: el.status,
    };
    if (el.modifiers.static) row.isStatic = true;
    if (el.modifiers.abstract || el.status === 'abstract') row.isAbstract = true;
    if (el.typeInferred) row.typeInferred = true;
    if (this.ctx.notes?.has(el.id)) row.hasNote = true;
    const git = this.ctx.git?.get(el.id);
    if (git) row.git = git;
    return row;
  }
}

function sortById<T extends { id: string }>(list: T[]): T[] {
  return list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

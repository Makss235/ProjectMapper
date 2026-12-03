// FR-B2 — inspector data (`ElementDetails`) for an IR element.
import type { FQN, IRElement, ProjectIR } from '../../shared/ir';
import type { ElementDetails } from '../../shared/protocol';
import type { Localizer } from '../l10n';
import { moduleFileName, sourceLanguage } from '../languages/files';
import { fieldText, signatureText } from './uml-class/member-text';

type IR = Readonly<ProjectIR>;

export function kindLabel(el: IRElement, l10n: Localizer): string {
  switch (el.kind) {
    case 'package': return l10n.t('package');
    case 'module': return l10n.t('module');
    case 'class':
      if (el.nativeKind === 'struct') return l10n.t('struct');
      if (el.nativeKind === 'union') return l10n.t('union');
      if (el.nativeKind === 'enum') return l10n.t('enum');
      return el.modifiers.abstract ? l10n.t('abstract class') : el.modifiers.dataclass ? l10n.t('dataclass') : l10n.t('class');
    case 'interface': return l10n.t('interface');
    case 'function': return l10n.t('function');
    case 'method': return l10n.t('method');
    case 'field': return el.modifiers.property ? l10n.t('property') : l10n.t('field');
  }
}

function modifiers(el: IRElement, l10n: Localizer): string[] {
  const out: string[] = [];
  if (el.modifiers.static) out.push(l10n.t('static'));
  if (el.modifiers.classMethod) out.push(l10n.t('classmethod'));
  if (el.modifiers.async) out.push(l10n.t('async'));
  if (el.modifiers.abstract) out.push(l10n.t('abstract'));
  if (el.modifiers.property) out.push(l10n.t('property'));
  if (el.modifiers.dataclass) out.push(l10n.t('dataclass'));
  return out;
}

export interface DetailsContext {
  notes?: ReadonlyMap<FQN, string>;
}

export function buildDetails(ir: IR, fqn: FQN, l10n: Localizer, ctx: DetailsContext = {}): ElementDetails | null {
  const el = ir.elements.get(fqn);
  if (!el) return null;
  const isFile = sourceLanguage(el.location.file) !== undefined;
  const d: ElementDetails = {
    fqn,
    kind: el.kind,
    name: el.kind === 'module' ? moduleFileName(el) : el.name,
    location: { file: el.location.file, line: isFile ? el.location.nameRange.startLine + 1 : 0 },
    kindLabel: kindLabel(el, l10n),
    status: el.status,
    modifiers: modifiers(el, l10n),
    decorators: [...el.decorators],
    visibility: el.visibility,
  };
  if (el.progress) d.progress = el.progress;
  if (el.description !== undefined) {
    d.description = el.description;
    if (el.descriptionSource) d.descriptionSource = el.descriptionSource;
  }
  const note = ctx.notes?.get(fqn);
  if (note) d.note = note;
  const kids = (ir.children.get(fqn) ?? []).map((id) => ir.elements.get(id)).filter((e): e is IRElement => e !== undefined);

  switch (el.kind) {
    case 'function':
    case 'method':
      d.signature = signatureText(el, false);
      d.params = el.params ?? [];
      if (el.returnType !== undefined) d.returnType = el.returnType;
      break;
    case 'field':
      if (el.type !== undefined) d.type = el.type;
      if (el.typeInferred) d.typeInferred = true;
      if (el.defaultValue !== undefined) d.defaultValue = el.defaultValue;
      if (el.fieldScope) d.fieldScope = el.fieldScope;
      d.signature = fieldText(el);
      break;
    case 'class':
    case 'interface': {
      const bases: NonNullable<ElementDetails['bases']> = [];
      for (const r of ir.relations) {
        if ((r.kind === 'inheritance' || r.kind === 'realization') && r.from === fqn) bases.push({ label: ir.elements.get(r.to)?.name ?? r.to, fqn: r.to });
      }
      for (const text of el.externalBases ?? []) bases.push({ label: text });
      if (bases.length > 0) d.bases = bases;
      const subs = ir.relations.filter((r) => (r.kind === 'inheritance' || r.kind === 'realization') && r.to === fqn).map((r) => r.from);
      if (subs.length > 0) d.subclasses = subs.sort();
      d.members = kids
        .filter((k) => k.kind === 'field' || k.kind === 'method')
        .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'field' ? -1 : 1))
        .map((k) => ({ fqn: k.id, label: k.kind === 'field' ? fieldText(k) : signatureText(k), status: k.status, section: k.kind === 'field' ? 'field' as const : 'method' as const }));
      break;
    }
    case 'module':
    case 'package': {
      const own = kids.filter((k) => k.location.file === el.location.file && (k.kind === 'class' || k.kind === 'interface' || k.kind === 'function'));
      if (own.length > 0) d.members = own.map((k) => ({ fqn: k.id, label: k.kind === 'function' ? signatureText(k) : k.name, status: k.status, section: k.kind === 'function' ? 'method' as const : 'field' as const }));
      const imports = ir.relations.filter((r) => r.kind === 'import' && r.from === fqn).map((r) => r.to);
      const importedBy = ir.relations.filter((r) => r.kind === 'import' && r.to === fqn).map((r) => r.from);
      if (imports.length > 0) d.imports = imports.sort();
      if (importedBy.length > 0) d.importedBy = importedBy.sort();
      break;
    }
  }
  for (const id of [...(d.imports ?? []), ...(d.importedBy ?? []), ...(d.subclasses ?? [])]) {
    const target = ir.elements.get(id);
    if (!target || sourceLanguage(target.location.file) === 'python') continue;
    (d.relatedLabels ??= {})[id] = target.kind === 'module' ? target.location.file : target.name;
  }
  return d;
}

// FR-C1.3 — validation of draft operations (errors block the operation, warnings are shown).
import type { Draft, DraftOp, ValidationResult } from '../../../shared/draft';
import type { FQN, IRElement, Param, ProjectIR } from '../../../shared/ir';
import type { Localizer } from '../../l10n';
import { draftElements, join } from '../../draft/ops';
import { isCapWords, isIdentifier, isKeyword, isSnakeCase } from './keywords';

type IR = Readonly<ProjectIR>;

export interface ValidateEnv {
  l10n: Localizer;
  /** True if `def _(<params>): pass` parses without errors (tree-sitter). */
  paramsParse(params: readonly Param[]): boolean;
}

const parentFqnOf = (fqn: FQN): FQN => (fqn.includes('.') ? fqn.slice(0, fqn.lastIndexOf('.')) : '');

export function validateOp(op: DraftOp, ir: IR, draft: Readonly<Draft>, env: ValidateEnv): ValidationResult {
  const { l10n } = env;
  const errors: string[] = [];
  const warnings: string[] = [];
  const ops = draft.ops.filter((o) => o.id !== op.id);
  const added = draftElements(ops);
  const deleted = new Set(ops.filter((o) => o.op === 'delete').map((o) => (o.op === 'delete' ? o.target : '')));
  const get = (fqn: FQN): IRElement | DraftOp | undefined => ir.elements.get(fqn) ?? added.get(fqn);
  const kindOf = (fqn: FQN): string | undefined => {
    const el = ir.elements.get(fqn);
    if (el) return el.kind;
    const a = added.get(fqn);
    return a ? { addModule: 'module', addClass: 'class', addMethod: 'method', addField: 'field' }[a.op as 'addModule'] : undefined;
  };
  const isClass = (fqn: FQN): boolean => kindOf(fqn) === 'class' || kindOf(fqn) === 'interface';

  /** Names taken in a scope (IR children + draft additions, minus deleted, with renames). */
  const namesIn = (scope: FQN, exclude?: FQN): Set<string> => {
    const names = new Set<string>();
    for (const id of ir.children.get(scope) ?? []) {
      if (id === exclude || deleted.has(id)) continue;
      const el = ir.elements.get(id);
      if (!el) continue;
      const renamed = ops.find((o) => o.op === 'rename' && o.target === id);
      names.add(renamed?.op === 'rename' ? renamed.newName : el.name);
    }
    for (const [fqn] of added) if (parentFqnOf(fqn) === scope && fqn !== exclude) names.add(fqn.slice(scope === '' ? 0 : scope.length + 1));
    return names;
  };

  const checkName = (name: string, scope: FQN, kind: 'class' | 'member' | 'module', exclude?: FQN): void => {
    if (!isIdentifier(name)) errors.push(l10n.t('"{0}" is not a valid Python identifier', name));
    else if (isKeyword(name)) errors.push(l10n.t('"{0}" is a Python keyword', name));
    else if (namesIn(scope, exclude).has(name)) errors.push(l10n.t('The name "{0}" is already taken', name));
    if (errors.length > 0) return;
    if (kind === 'class' && !isCapWords(name)) warnings.push(l10n.t('Class names are usually CapWords'));
    if (kind === 'member' && !isSnakeCase(name)) warnings.push(l10n.t('Method and field names are usually snake_case'));
  };

  const checkParams = (params: readonly Param[]): void => {
    let seenDefault = false;
    for (const p of params) {
      if (!isIdentifier(p.name) || isKeyword(p.name)) {
        errors.push(l10n.t('Invalid parameter list: "{0}" is not a valid parameter name', p.name));
        return;
      }
      if (p.kind === 'positional' || p.kind === 'positional-only') {
        if (p.default !== undefined) seenDefault = true;
        else if (seenDefault) {
          errors.push(l10n.t('Invalid parameter list: a parameter without a default value follows one with a default'));
          return;
        }
      }
    }
    const names = params.map((p) => p.name);
    if (new Set(names).size !== names.length) {
      errors.push(l10n.t('Invalid parameter list: duplicate parameter names'));
      return;
    }
    if (!env.paramsParse(params)) errors.push(l10n.t('Invalid parameter list: syntax error'));
  };

  const ancestors = (cls: FQN): Set<FQN> => {
    const out = new Set<FQN>();
    const stack = [cls];
    while (stack.length > 0) {
      const cur = stack.pop() as FQN;
      const bases = [
        ...ir.relations.filter((r) => (r.kind === 'inheritance' || r.kind === 'realization') && r.from === cur && !ops.some((o) => o.op === 'removeBase' && o.cls === cur && o.base === r.to)).map((r) => r.to),
        ...ops.flatMap((o) => (o.op === 'addBase' && o.cls === cur ? [o.base] : o.op === 'addClass' && join(o.module, o.name) === cur ? o.bases : [])),
      ];
      for (const b of bases) if (!out.has(b)) { out.add(b); stack.push(b); }
    }
    return out;
  };

  switch (op.op) {
    case 'addModule': {
      if (op.package !== '' && kindOf(op.package) !== 'package') errors.push(l10n.t('Package {0} is not found', op.package));
      checkName(op.name, op.package, 'module');
      break;
    }
    case 'addClass': {
      const k = kindOf(op.module);
      if (k !== 'module' && k !== 'package') errors.push(l10n.t('Module {0} is not found', op.module));
      checkName(op.name, op.module, 'class');
      for (const b of op.bases) if (!isClass(b)) errors.push(l10n.t('Base class {0} is not found', b));
      break;
    }
    case 'addMethod':
    case 'addField': {
      if (!isClass(op.owner)) errors.push(l10n.t('Class {0} is not found', op.owner));
      checkName(op.name, op.owner, 'member');
      if (op.op === 'addMethod') checkParams(op.params);
      break;
    }
    case 'addBase': {
      if (!isClass(op.cls)) errors.push(l10n.t('Class {0} is not found', op.cls));
      if (!isClass(op.base)) errors.push(l10n.t('Base class {0} is not found', op.base));
      else if (op.cls === op.base || ancestors(op.base).has(op.cls)) errors.push(l10n.t('The inheritance would create a cycle'));
      else if (ancestors(op.cls).has(op.base) && (ir.relations.some((r) => r.from === op.cls && r.to === op.base) || ops.some((o) => o.op === 'addBase' && o.cls === op.cls && o.base === op.base))) errors.push(l10n.t('{0} already inherits from {1}', op.cls, op.base));
      break;
    }
    case 'removeBase': {
      const exists = ir.relations.some((r) => (r.kind === 'inheritance' || r.kind === 'realization') && r.from === op.cls && r.to === op.base);
      if (!exists) errors.push(l10n.t('This operation is not allowed for {0}', `${op.cls} → ${op.base}`));
      break;
    }
    case 'delete': {
      const el = ir.elements.get(op.target);
      const a = added.get(op.target);
      if (!el && !a) {
        errors.push(l10n.t('{0} is not found', op.target));
        break;
      }
      if (el) {
        if (el.kind === 'module' || el.kind === 'package') errors.push(l10n.t('Modules and packages cannot be deleted from the diagram'));
        else if (el.kind === 'field' && el.fieldScope === 'instance') errors.push(l10n.t('An instance field is set in the code of methods — delete it manually'));
        else if (el.kind === 'field' && el.modifiers.property) errors.push(l10n.t('This operation is not allowed for {0}', el.name));
        if (errors.length > 0) break;
        const lines = el.location.range.endLine - el.location.range.startLine + 1;
        if (el.status === 'implemented' || el.status === 'partial') warnings.push(l10n.t('{0} lines of implementation will be deleted', lines));
        if (el.kind === 'class' || el.kind === 'interface') {
          const dependents = ir.relations.filter((r) => r.to === op.target && r.from !== op.target && r.kind !== 'import').map((r) => r.from);
          if (dependents.length > 0) warnings.push(l10n.t('Referenced by: {0}', [...new Set(dependents)].join(', ')));
        }
      }
      break;
    }
    case 'rename': {
      const el = get(op.target);
      const kind = kindOf(op.target);
      if (!el) errors.push(l10n.t('{0} is not found', op.target));
      else if (kind === 'module' || kind === 'package') errors.push(l10n.t('Modules and packages cannot be renamed from the diagram'));
      else checkName(op.newName, parentFqnOf(op.target), kind === 'class' || kind === 'interface' ? 'class' : 'member', op.target);
      break;
    }
    case 'changeSignature': {
      const el = ir.elements.get(op.target);
      const a = added.get(op.target);
      if (!el && !a) errors.push(l10n.t('{0} is not found', op.target));
      else if (el && el.kind !== 'method' && el.kind !== 'function') errors.push(l10n.t('This operation is not allowed for {0}', el.name));
      else if (el && el.status !== 'stub') errors.push(l10n.t('Only the signature of a stub can be changed'));
      if (errors.length === 0) checkParams(op.params);
      break;
    }
    case 'changeFieldType': {
      const el = ir.elements.get(op.target);
      const a = added.get(op.target);
      if (!el && !a) errors.push(l10n.t('{0} is not found', op.target));
      else if (el && el.kind !== 'field') errors.push(l10n.t('This operation is not allowed for {0}', el.name));
      else if (el && (el.fieldScope === 'instance' || el.modifiers.property)) errors.push(l10n.t('The type of an instance field is set in the code of methods'));
      break;
    }
  }
  return { errors, warnings };
}

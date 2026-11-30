// FR-C3 — preconditions of draft operations against the current IR.
import type { Draft, DraftConflict, DraftConflictKind, DraftOp } from '../../shared/draft';
import type { FQN, IRElement, ProjectIR } from '../../shared/ir';
import type { Localizer } from '../l10n';
import { addedFqn, addedKind, draftElements, join } from './ops';

type IR = Readonly<ProjectIR>;

function hasBase(ir: IR, cls: FQN, base: FQN): boolean {
  return ir.relations.some((r) => (r.kind === 'inheritance' || r.kind === 'realization') && r.from === cls && r.to === base);
}

function message(kind: DraftConflictKind, l10n: Localizer, name: string): string {
  switch (kind) {
    case 'owner-missing': return l10n.t('The owner of {0} no longer exists in the code', name);
    case 'already-exists': return l10n.t('{0} already exists in the code — remove it from the draft?', name);
    case 'target-missing': return l10n.t('{0} no longer exists in the code', name);
    case 'target-changed': return l10n.t('{0} was changed in the code after the operation was added', name);
    case 'base-missing': return l10n.t('The base class of {0} no longer exists', name);
  }
}

/** Kind of an element as an add-operation would create it, for "already exists" checks. */
function sameKind(el: IRElement, kind: IRElement['kind'] | undefined): boolean {
  if (kind === 'class') return el.kind === 'class' || el.kind === 'interface';
  if (kind === 'module') return el.kind === 'module' || el.kind === 'package';
  return el.kind === kind;
}

export function computeConflicts(draft: Readonly<Draft>, ir: IR, l10n: Localizer): DraftConflict[] {
  const added = draftElements(draft.ops);
  const exists = (fqn: FQN): boolean => ir.elements.has(fqn) || added.has(fqn);
  const out: DraftConflict[] = [];
  const push = (op: DraftOp, kind: DraftConflictKind, name: string): void => {
    out.push({ opId: op.id, kind, message: message(kind, l10n, name) });
  };
  for (const op of draft.ops) {
    switch (op.op) {
      case 'addModule':
      case 'addClass':
      case 'addMethod':
      case 'addField': {
        const fqn = addedFqn(op) as FQN;
        const owner = op.op === 'addModule' ? op.package : op.op === 'addClass' ? op.module : op.owner;
        const ownerOk = op.op === 'addModule' ? owner === '' || ir.elements.get(owner)?.kind === 'package' || added.has(owner) : exists(owner);
        if (!ownerOk) push(op, 'owner-missing', fqn);
        else if (ir.elements.has(fqn)) push(op, 'already-exists', fqn);
        else if (op.op === 'addClass') {
          const missingBase = op.bases.find((b) => !exists(b));
          if (missingBase !== undefined) push(op, 'base-missing', fqn);
        }
        break;
      }
      case 'addBase':
        if (!exists(op.cls)) push(op, 'owner-missing', op.cls);
        else if (!exists(op.base)) push(op, 'base-missing', op.cls);
        else if (hasBase(ir, op.cls, op.base)) push(op, 'already-exists', `${op.cls} → ${op.base}`);
        break;
      case 'removeBase':
        if (!hasBase(ir, op.cls, op.base)) push(op, 'target-missing', `${op.cls} → ${op.base}`);
        break;
      case 'delete': {
        const el = ir.elements.get(op.target);
        if (!el) push(op, 'target-missing', op.target);
        else if ((op.expectBodyHash !== undefined && el.bodyHash !== op.expectBodyHash) || (op.expectSignatureHash !== undefined && el.signatureHash !== op.expectSignatureHash)) push(op, 'target-changed', op.target);
        break;
      }
      case 'rename':
      case 'changeSignature':
      case 'changeFieldType': {
        // These operations carry no expected hash (§5.3); "changed" is detected by the rules that
        // allowed them: signature changes only for stubs, type changes only for class fields.
        const el = ir.elements.get(op.target);
        if (!el) push(op, 'target-missing', op.target);
        else if (op.op === 'changeSignature' && el.status !== 'stub') push(op, 'target-changed', op.target);
        else if (op.op === 'changeFieldType' && el.fieldScope === 'instance') push(op, 'target-changed', op.target);
        break;
      }
    }
  }
  return out;
}

/** True if the result of an operation is already in the code (FR-C2.5 reconcile). */
export function isApplied(op: DraftOp, ir: IR): boolean {
  switch (op.op) {
    case 'addModule':
    case 'addClass':
    case 'addMethod':
    case 'addField': {
      const el = ir.elements.get(addedFqn(op) as FQN);
      return !!el && sameKind(el, addedKind(op));
    }
    case 'addBase':
      return hasBase(ir, op.cls, op.base);
    case 'removeBase':
      return ir.elements.has(op.cls) && !hasBase(ir, op.cls, op.base);
    case 'delete':
      return !ir.elements.has(op.target);
    case 'rename': {
      const parent = op.target.includes('.') ? op.target.slice(0, op.target.lastIndexOf('.')) : '';
      return !ir.elements.has(op.target) && ir.elements.has(join(parent, op.newName));
    }
    case 'changeSignature': {
      const el = ir.elements.get(op.target);
      if (!el) return false;
      const norm = (s: string | undefined): string => (s ?? '').replace(/\s+/g, '');
      return JSON.stringify((el.params ?? []).map((p) => [p.name, norm(p.type), norm(p.default), p.kind])) === JSON.stringify(op.params.map((p) => [p.name, norm(p.type), norm(p.default), p.kind])) && norm(el.returnType) === norm(op.returns);
    }
    case 'changeFieldType': {
      const el = ir.elements.get(op.target);
      return !!el && (el.type ?? '').replace(/\s+/g, '') === op.type.replace(/\s+/g, '');
    }
  }
}

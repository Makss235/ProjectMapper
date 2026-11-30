// Helpers over draft operations: which element an operation adds / targets, dependencies.
import type { DraftOp } from '../../shared/draft';
import type { FQN, IRElement, ProjectIR } from '../../shared/ir';

export function join(parent: FQN, name: string): FQN {
  return parent === '' ? name : `${parent}.${name}`;
}

/** FQN of the element an add-operation creates (undefined for other operations). */
export function addedFqn(op: DraftOp): FQN | undefined {
  switch (op.op) {
    case 'addModule': return join(op.package, op.name);
    case 'addClass': return join(op.module, op.name);
    case 'addMethod':
    case 'addField': return join(op.owner, op.name);
    default: return undefined;
  }
}

/** Element the operation is about (for "show on diagram"). */
export function targetFqn(op: DraftOp): FQN {
  switch (op.op) {
    case 'addBase':
    case 'removeBase': return op.cls;
    case 'delete':
    case 'rename':
    case 'changeSignature':
    case 'changeFieldType': return op.target;
    default: return addedFqn(op) ?? '';
  }
}

/** Parent FQN an add-operation depends on. */
export function parentOf(op: DraftOp): FQN | undefined {
  switch (op.op) {
    case 'addModule': return op.package;
    case 'addClass': return op.module;
    case 'addMethod':
    case 'addField': return op.owner;
    case 'addBase':
    case 'removeBase': return op.cls;
    default: return undefined;
  }
}

/** Map FQN → add-operation for elements added in the draft. */
export function draftElements(ops: readonly DraftOp[]): Map<FQN, DraftOp> {
  const m = new Map<FQN, DraftOp>();
  for (const op of ops) {
    const fqn = addedFqn(op);
    if (fqn !== undefined) m.set(fqn, op);
  }
  return m;
}

/** Operations that depend on the element `fqn` (its members, bases, nested additions). */
export function dependentsOf(ops: readonly DraftOp[], fqn: FQN): DraftOp[] {
  const prefix = `${fqn}.`;
  return ops.filter((op) => {
    const p = parentOf(op);
    const extra = op.op === 'addBase' ? op.base : op.op === 'addClass' ? op.bases.join('\n') : '';
    return (p !== undefined && (p === fqn || p.startsWith(prefix))) || extra.split('\n').includes(fqn);
  });
}

/** Element kind an add-operation creates. */
export function addedKind(op: DraftOp): IRElement['kind'] | undefined {
  switch (op.op) {
    case 'addModule': return 'module';
    case 'addClass': return 'class';
    case 'addMethod': return 'method';
    case 'addField': return 'field';
    default: return undefined;
  }
}

/** True if an element exists in the IR or is added by the draft. */
export function existsWithDraft(ir: Readonly<ProjectIR>, ops: readonly DraftOp[], fqn: FQN): boolean {
  return ir.elements.has(fqn) || draftElements(ops).has(fqn);
}

/** File an operation edits (for grouping in the Changes view). */
export function opFile(ir: Readonly<ProjectIR>, ops: readonly DraftOp[], op: DraftOp): string {
  const fileOf = (fqn: FQN): string | undefined => {
    for (let cur: FQN | undefined = fqn; cur !== undefined && cur !== ''; cur = cur.includes('.') ? cur.slice(0, cur.lastIndexOf('.')) : undefined) {
      const el = ir.elements.get(cur);
      if (el) return el.location.file.endsWith('.py') ? el.location.file : `${el.location.file}/__init__.py`;
      const add = draftElements(ops).get(cur);
      if (add?.op === 'addModule') {
        const pkg = ir.elements.get(add.package);
        const folder = pkg ? (pkg.location.file.endsWith('__init__.py') ? pkg.location.file.slice(0, -'/__init__.py'.length) : pkg.location.file) : add.package.split('.').join('/');
        return `${folder === '.' ? '' : `${folder}/`}${add.name}.py`;
      }
    }
    return undefined;
  };
  if (op.op === 'addModule') return fileOf(join(op.package, op.name)) ?? `${op.name}.py`;
  return fileOf(targetFqn(op)) ?? '';
}

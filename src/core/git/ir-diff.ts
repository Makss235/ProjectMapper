// FR-B6.3 — IR diff by FQN: added / removed / modified (signature, body); containers (class,
// module, package) are modified when they or any descendant changed. Rename = removed + added.
import type { GitMark } from '../../shared/diagram-model';
import type { FQN, IRElement, ProjectIR } from '../../shared/ir';
import type { CompareSummary } from '../../shared/protocol';

export interface ElementDiff {
  mark: GitMark;
  what?: ('signature' | 'body')[];
  /** Containers: names of children removed since `a`. */
  removedChildren?: string[];
  /** Containers: FQNs of changed descendants. */
  changedChildren?: FQN[];
}

export type IrDiff = Map<FQN, ElementDiff>;

const CONTAINERS = new Set(['class', 'interface', 'module', 'package']);

function ownChange(a: IRElement, b: IRElement): ('signature' | 'body')[] {
  const what: ('signature' | 'body')[] = [];
  if ((a.signatureHash ?? '') !== (b.signatureHash ?? '')) what.push('signature');
  if ((a.bodyHash ?? '') !== (b.bodyHash ?? '')) what.push('body');
  return what;
}

export function irDiff(a: Readonly<ProjectIR>, b: Readonly<ProjectIR>): IrDiff {
  const out: IrDiff = new Map();
  for (const [fqn, el] of b.elements) {
    const old = a.elements.get(fqn);
    if (!old) out.set(fqn, { mark: 'added' });
    else {
      const what = ownChange(old, el);
      if (what.length > 0) out.set(fqn, { mark: 'modified', what });
    }
  }
  for (const [fqn] of a.elements) if (!b.elements.has(fqn)) out.set(fqn, { mark: 'removed' });

  // Propagate to containers (in both IRs, so removed children mark their surviving parents).
  const parentOf = (fqn: FQN): FQN | undefined => b.elements.get(fqn)?.parent ?? a.elements.get(fqn)?.parent;
  for (const [fqn, d] of [...out]) {
    let child = fqn;
    for (let p = parentOf(fqn); p !== undefined; child = p, p = parentOf(p)) {
      const inB = b.elements.get(p);
      if (!inB || !a.elements.has(p) || !CONTAINERS.has(inB.kind)) continue;
      const cur = out.get(p) ?? { mark: 'modified' as GitMark };
      if (cur.mark !== 'modified') break;
      if (child === fqn && d.mark === 'removed') cur.removedChildren = [...(cur.removedChildren ?? []), a.elements.get(fqn)?.name ?? fqn];
      if (child === fqn) cur.changedChildren = [...(cur.changedChildren ?? []), fqn];
      out.set(p, cur);
    }
  }
  return out;
}

/** Marks for the diagram of the newer side (`b`): added / modified (removed elements are not drawn). */
export function marksForB(diff: IrDiff): Map<FQN, GitMark> {
  return new Map([...diff].filter(([, d]) => d.mark !== 'removed').map(([fqn, d]) => [fqn, d.mark]));
}

/** Marks for the older side (`a`) of a comparison: removed / modified. */
export function marksForA(diff: IrDiff): Map<FQN, GitMark> {
  return new Map([...diff].filter(([, d]) => d.mark !== 'added').map(([fqn, d]) => [fqn, d.mark]));
}

/** «+3 · −1 · ~5»: counts of non-container elements (members, functions, classes without children changes). */
export function summarize(diff: IrDiff, b: Readonly<ProjectIR>, a: Readonly<ProjectIR>): CompareSummary {
  let added = 0;
  let removed = 0;
  let modified = 0;
  for (const [fqn, d] of diff) {
    const kind = (b.elements.get(fqn) ?? a.elements.get(fqn))?.kind;
    if (kind === 'module' || kind === 'package') continue;
    if (d.mark === 'added') added++;
    else if (d.mark === 'removed') removed++;
    else if ((d.what?.length ?? 0) > 0) modified++;
  }
  return { added, removed, modified };
}

// FR-B5.2 — aggregate implementation status of classes, modules and packages.
import type { FQN, ImplStatus, IRElement } from '../../shared/ir';

/** Status from counts of implemented / total callables (abstract ones are not counted). */
export function aggregateStatus(implemented: number, total: number): ImplStatus {
  if (total === 0) return 'none';
  if (implemented === total) return 'implemented';
  if (implemented === 0) return 'stub';
  return 'partial';
}

type Counts = [implemented: number, total: number];

function countCallable(el: IRElement, acc: Counts): void {
  if (el.status === 'implemented') {
    acc[0]++;
    acc[1]++;
  } else if (el.status === 'stub') {
    acc[1]++;
  }
}

function setAggregate(el: IRElement, c: Counts): void {
  el.progress = { implemented: c[0], total: c[1] };
  el.status = el.kind === 'interface' ? 'abstract' : aggregateStatus(c[0], c[1]);
}

/**
 * Fills `status` / `progress` of the classes of a module (methods incl. nested classes) and of the
 * module itself (methods of all its classes + module functions). Mutates the elements.
 * Sub-modules of a package are not included (see `aggregatePackages`).
 */
export function aggregateModule(moduleEl: IRElement, byParent: ReadonlyMap<FQN, readonly IRElement[]>): Counts {
  const classCounts = (cls: IRElement): Counts => {
    const acc: Counts = [0, 0];
    for (const k of byParent.get(cls.id) ?? []) {
      if (k.kind === 'method') countCallable(k, acc);
      else if (k.kind === 'class' || k.kind === 'interface') {
        const [i, t] = classCounts(k);
        acc[0] += i;
        acc[1] += t;
      }
    }
    setAggregate(cls, acc);
    return acc;
  };
  const acc: Counts = [0, 0];
  for (const k of byParent.get(moduleEl.id) ?? []) {
    if (k.location.file !== moduleEl.location.file) continue; // sub-modules of a package
    if (k.kind === 'function') countCallable(k, acc);
    else if (k.kind === 'class' || k.kind === 'interface') {
      const [i, t] = classCounts(k);
      acc[0] += i;
      acc[1] += t;
    }
  }
  setAggregate(moduleEl, acc);
  return acc;
}

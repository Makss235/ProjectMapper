import type { DiagramEdge } from '../../shared/diagram-model';
import { ARROW, isTriangle, RELATION_KINDS, TRIANGLE } from './edges/edge-style';

export function markerFor(kind: DiagramEdge['kind'], highlighted: boolean): string {
  return `pm-marker-${kind}${highlighted ? '-hi' : ''}`;
}

export function MarkerDefs(): JSX.Element {
  return (
    <svg className="pm-marker-defs" aria-hidden="true" width="0" height="0" style={{ position: 'absolute' }}>
      <defs>
        {RELATION_KINDS.flatMap((kind) => [false, true].map((highlighted) => {
          const id = markerFor(kind, highlighted);
          const triangle = isTriangle(kind);
          return (
            <marker key={id} id={id} viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d={triangle ? TRIANGLE : ARROW} className={`pm-edge-marker pm-edge-${kind}${highlighted ? ' pm-edge-hi' : ''}${triangle ? ' pm-marker-hollow' : ''}`} />
            </marker>
          );
        }))}
      </defs>
    </svg>
  );
}

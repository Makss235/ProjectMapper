// §7.4 — SVG markers: hollow triangle (inheritance / realization), open arrow (others).
export const MARKER_TRIANGLE = 'pm-marker-triangle';
export const MARKER_ARROW = 'pm-marker-arrow';
export const MARKER_TRIANGLE_HI = 'pm-marker-triangle-hi';
export const MARKER_ARROW_HI = 'pm-marker-arrow-hi';

export function markerFor(kind: string, highlighted: boolean): string {
  const triangle = kind === 'inheritance' || kind === 'realization';
  if (highlighted) return triangle ? MARKER_TRIANGLE_HI : MARKER_ARROW_HI;
  return triangle ? MARKER_TRIANGLE : MARKER_ARROW;
}

export function MarkerDefs(): JSX.Element {
  return (
    <svg className="pm-marker-defs" aria-hidden="true" width="0" height="0" style={{ position: 'absolute' }}>
      <defs>
        {[['', 'pm-edge-color'], ['-hi', 'pm-edge-color-hi']].map(([suffix, cls]) => (
          <g key={suffix}>
            <marker id={`pm-marker-triangle${suffix}`} viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M1,1 L11,6 L1,11 Z" className={`${cls} pm-marker-hollow`} />
            </marker>
            <marker id={`pm-marker-arrow${suffix}`} viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M1,1 L11,6 L1,11" className={`${cls} pm-marker-open`} />
            </marker>
          </g>
        ))}
      </defs>
    </svg>
  );
}

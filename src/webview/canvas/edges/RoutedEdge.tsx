import { BaseEdge, type EdgeProps } from '@xyflow/react';
import type { DiagramEdge } from '../../../shared/diagram-model';
import { markerFor } from '../markers';
import type { Point } from '../placement';
import type { EdgeLabels } from './edge-labels';
import { edgeWidth, relationLabel } from './edge-style';

export interface EdgeData extends Record<string, unknown> {
  edge: DiagramEdge;
  route: Point[];
  label?: EdgeLabels;
  highlighted: boolean;
  muted: boolean;
}

export function RoutedEdge({ id, data }: EdgeProps & { data?: EdgeData }): JSX.Element | null {
  if (!data || data.route.length < 2) return null;
  const { edge, route, label, highlighted, muted } = data;
  const path = route.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
  const width = edgeWidth(edge.kind, edge.weight);
  const cls = `pm-edge pm-edge-${edge.kind}${highlighted ? ' pm-edge-hi' : ''}${edge.git ? ` pm-edge-git-${edge.git}` : ''}${edge.draft ? ` pm-edge-draft-${edge.draft}` : ''}`;
  return (
    <g className={muted ? 'pm-edge-muted' : undefined} data-edge-width={width}>
      <title>{[relationLabel(edge.kind), edge.label, edge.multiplicity].filter(Boolean).join('\n')}</title>
      {highlighted && <path d={path} className="pm-edge-halo" strokeWidth={width + 4} />}
      <BaseEdge id={id} path={path} className={cls} interactionWidth={14}
        markerEnd={`url(#${markerFor(edge.kind, highlighted)})`}
        style={{ strokeWidth: width + (highlighted ? 0.5 : 0) }} />
      {label && (['name', 'multiplicity'] as const).map((kind) => {
        const text = label[kind];
        if (!text) return null;
        const x = text.x + text.width / 2;
        const y = text.y + text.height / 2;
        return (
          <text key={kind} className={`pm-edge-caption pm-edge-caption-${kind}`} x={x} y={y}
            textAnchor="middle" dominantBaseline="central" transform={text.vertical ? `rotate(-90 ${x} ${y})` : undefined}>
            {text.text}
          </text>
        );
      })}
    </g>
  );
}

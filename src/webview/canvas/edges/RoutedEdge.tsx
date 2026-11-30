// §7.4 / FR-B1.5 — edges drawn along ELK routes; when an end node was moved since the layout,
// a smooth-step path between the node borders is used until the next full layout.
import { BaseEdge, getSmoothStepPath, Position, useInternalNode, type EdgeProps } from '@xyflow/react';
import type { DiagramEdge } from '../../../shared/diagram-model';
import { markerFor } from '../markers';
import type { Point } from '../placement';

export interface EdgeData extends Record<string, unknown> {
  edge: DiagramEdge;
  route?: Point[];
  highlighted: boolean;
}

export function edgeStyle(e: DiagramEdge): { dash?: string; width: number } {
  switch (e.kind) {
    case 'realization':
    case 'dependency':
      return { dash: '6 4', width: 1 };
    case 'import':
      return { dash: '4 4', width: Math.min(4, 1 + Math.log2(Math.max(1, e.weight ?? 1))) };
    default:
      return { width: 1 };
  }
}

export function polylinePath(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
}

interface Box { x: number; y: number; w: number; h: number }

/** Border points of two boxes facing each other, with the React Flow side for each. */
export function floatingEnds(s: Box, t: Box): { sx: number; sy: number; sp: Position; tx: number; ty: number; tp: Position } {
  const scx = s.x + s.w / 2, scy = s.y + s.h / 2, tcx = t.x + t.w / 2, tcy = t.y + t.h / 2;
  const dx = tcx - scx, dy = tcy - scy;
  if (Math.abs(dy) * (s.w + t.w) >= Math.abs(dx) * (s.h + t.h)) {
    return dy >= 0
      ? { sx: scx, sy: s.y + s.h, sp: Position.Bottom, tx: tcx, ty: t.y, tp: Position.Top }
      : { sx: scx, sy: s.y, sp: Position.Top, tx: tcx, ty: t.y + t.h, tp: Position.Bottom };
  }
  return dx >= 0
    ? { sx: s.x + s.w, sy: scy, sp: Position.Right, tx: t.x, ty: tcy, tp: Position.Left }
    : { sx: s.x, sy: scy, sp: Position.Left, tx: t.x + t.w, ty: tcy, tp: Position.Right };
}

export function RoutedEdge({ id, source, target, data }: EdgeProps & { data?: EdgeData }): JSX.Element | null {
  const sNode = useInternalNode(source);
  const tNode = useInternalNode(target);
  if (!data || !sNode || !tNode) return null;
  const e = data.edge;
  let path: string;
  let end: Point;
  let mid: Point;
  if (data.route && data.route.length >= 2) {
    path = polylinePath(data.route);
    end = data.route[data.route.length - 1];
    const m = data.route[Math.floor((data.route.length - 1) / 2)];
    const m2 = data.route[Math.floor((data.route.length - 1) / 2) + 1] ?? m;
    mid = { x: (m.x + m2.x) / 2, y: (m.y + m2.y) / 2 };
  } else {
    const box = (n: typeof sNode): Box => ({ x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, w: n.measured.width ?? 0, h: n.measured.height ?? 0 });
    const f = floatingEnds(box(sNode), box(tNode));
    const [p, lx, ly] = getSmoothStepPath({ sourceX: f.sx, sourceY: f.sy, sourcePosition: f.sp, targetX: f.tx, targetY: f.ty, targetPosition: f.tp, borderRadius: 6 });
    path = p;
    end = { x: f.tx, y: f.ty };
    mid = { x: lx, y: ly };
  }
  const st = edgeStyle(e);
  const cls = `pm-edge pm-edge-${e.kind}${data.highlighted ? ' pm-edge-hi' : ''}${e.git ? ` pm-edge-git-${e.git}` : ''}${e.draft ? ` pm-edge-draft-${e.draft}` : ''}`;
  return (
    <>
      <BaseEdge id={id} path={path} className={cls} markerEnd={`url(#${markerFor(e.kind, data.highlighted)})`} style={{ strokeWidth: st.width, strokeDasharray: st.dash }} />
      {e.label && <text className="pm-edge-label" x={mid.x + 4} y={mid.y - 4}>{e.label}</text>}
      {e.multiplicity && <text className="pm-edge-label pm-edge-mult" x={end.x + 6} y={end.y - 6}>{e.multiplicity}</text>}
    </>
  );
}

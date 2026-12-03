// FR-B1.5 — layout input for ELK, placement of new nodes next to saved ones, overlap resolution.
// Pure functions (unit-tested).
import type { DiagramEdge, Positions } from '../../shared/diagram-model';

export interface Size { width: number; height: number }
export interface Rect extends Size { x: number; y: number }
export type Point = { x: number; y: number };

export const ELK_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.spacing.nodeNode': '40',
  'elk.spacing.edgeNode': '12',
  'elk.spacing.edgeEdge': '7',
  'elk.layered.spacing.nodeNodeBetweenLayers': '60',
  'elk.layered.spacing.edgeNodeBetweenLayers': '14',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '8',
  'elk.layered.crossingMinimization.greedySwitch.type': 'TWO_SIDED',
  'elk.layered.thoroughness': '12',
};

export interface ElkNode { id: string; width: number; height: number; x?: number; y?: number }
export interface ElkSection { startPoint: Point; endPoint: Point; bendPoints?: Point[] }
export interface ElkEdge { id: string; sources: string[]; targets: string[]; sections?: ElkSection[] }
export interface ElkGraph { id: string; layoutOptions: Record<string, string>; children: ElkNode[]; edges: ElkEdge[] }

/** Inheritance / realization are laid out from the base to the subclass, so bases end up on top. */
export function isReversedInLayout(kind: DiagramEdge['kind']): boolean {
  return kind === 'inheritance' || kind === 'realization';
}

/** Deterministic ELK graph: nodes and edges sorted by id; self loops and dangling edges dropped. */
export function buildElkGraph(sizes: ReadonlyMap<string, Size>, edges: readonly DiagramEdge[]): ElkGraph {
  const ids = [...sizes.keys()].sort();
  const children = ids.map((id) => ({ id, width: Math.max(1, Math.round(sizes.get(id)?.width ?? 1)), height: Math.max(1, Math.round(sizes.get(id)?.height ?? 1)) }));
  const present = new Set(ids);
  const elkEdges = [...edges]
    .filter((e) => present.has(e.source) && present.has(e.target) && e.source !== e.target)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((e) => (isReversedInLayout(e.kind) ? { id: e.id, sources: [e.target], targets: [e.source] } : { id: e.id, sources: [e.source], targets: [e.target] }));
  return { id: 'root', layoutOptions: ELK_OPTIONS, children, edges: elkEdges };
}

export interface LayoutResult {
  positions: Positions;
  /** Edge routes in diagram coordinates, from the edge source to its target (as drawn). */
  routes: Record<string, Point[]>;
}

export function readElkResult(graph: ElkGraph, edges: readonly DiagramEdge[]): LayoutResult {
  const positions: Positions = {};
  for (const n of graph.children) positions[n.id] = { x: n.x ?? 0, y: n.y ?? 0 };
  const kinds = new Map(edges.map((e) => [e.id, e.kind]));
  const routes: Record<string, Point[]> = {};
  for (const e of graph.edges) {
    const s = e.sections?.[0];
    if (!s) continue;
    const points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((p) => ({ x: p.x, y: p.y }));
    const kind = kinds.get(e.id);
    routes[e.id] = kind && isReversedInLayout(kind) ? points.reverse() : points;
  }
  return { positions, routes };
}

export function intersects(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

export function boundsOf(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const x2 = Math.max(...rects.map((r) => r.x + r.width));
  const y2 = Math.max(...rects.map((r) => r.y + r.height));
  return { x, y, width: x2 - x, height: y2 - y };
}

export const NEW_NODE_GAP = 60;
export const OVERLAP_STEP = 20;

/** A worker failure still leaves clearance between cards of different sizes. */
export function gridPositions(sizes: ReadonlyMap<string, Size>): Positions {
  const columns = Math.max(1, Math.ceil(Math.sqrt(sizes.size)));
  const widths: number[] = [];
  const heights: number[] = [];
  const nodes = [...sizes];
  nodes.forEach(([, size], i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    widths[col] = Math.max(widths[col] ?? 0, size.width);
    heights[row] = Math.max(heights[row] ?? 0, size.height);
  });
  const offsets = (lengths: number[]): number[] => {
    let next = 0;
    return lengths.map((length) => {
      const current = next;
      next += length + NEW_NODE_GAP;
      return current;
    });
  };
  const xs = offsets(widths);
  const ys = offsets(heights);
  return Object.fromEntries(nodes.map(([id], i) => [id, { x: xs[i % columns], y: ys[Math.floor(i / columns)] }]));
}

/**
 * FR-B1.5: positions of new nodes. A new node N with a neighbour M that has a saved position gets
 * `saved(M) + (elk(N) − elk(M))`; otherwise it goes to the right of the existing nodes (+60 px),
 * top to bottom. Then overlaps are resolved by moving right in 20 px steps.
 */
export function placeNewNodes(
  newIds: readonly string[],
  saved: Positions,
  elk: Positions,
  sizes: ReadonlyMap<string, Size>,
  edges: readonly DiagramEdge[],
): Positions {
  const result: Positions = {};
  const rectOf = (id: string, p: Point): Rect => ({ x: p.x, y: p.y, width: sizes.get(id)?.width ?? 0, height: sizes.get(id)?.height ?? 0 });
  const placed: Rect[] = Object.entries(saved).filter(([id]) => sizes.has(id)).map(([id, p]) => rectOf(id, p));
  const bounds = boundsOf(placed);
  let columnY = bounds?.y ?? 0;
  const columnX = bounds ? bounds.x + bounds.width + NEW_NODE_GAP : 0;
  const neighbours = (id: string): string[] => edges.flatMap((e) => (e.source === id ? [e.target] : e.target === id ? [e.source] : [])).filter((m) => saved[m] !== undefined).sort();
  for (const id of [...newIds].sort()) {
    const m = neighbours(id)[0];
    let p: Point;
    if (m !== undefined && elk[id] && elk[m]) {
      p = { x: saved[m].x + (elk[id].x - elk[m].x), y: saved[m].y + (elk[id].y - elk[m].y) };
    } else {
      p = { x: columnX, y: columnY };
      columnY += (sizes.get(id)?.height ?? 0) + NEW_NODE_GAP / 2;
    }
    let r = rectOf(id, p);
    for (let guard = 0; guard < 500 && placed.some((q) => intersects(r, q)); guard++) r = { ...r, x: r.x + OVERLAP_STEP };
    placed.push(r);
    result[id] = { x: r.x, y: r.y };
  }
  return result;
}

/**
 * FR-B1.5: a node that changed its size stays in place; nodes it now overlaps move down until
 * nothing overlaps (cascading).
 */
export function pushDownOverlaps(resized: readonly string[], positions: Positions, sizes: ReadonlyMap<string, Size>): Positions {
  const pos: Positions = { ...positions };
  const rect = (id: string): Rect => ({ x: pos[id].x, y: pos[id].y, width: sizes.get(id)?.width ?? 0, height: sizes.get(id)?.height ?? 0 });
  const moved: Positions = {};
  const queue = [...resized].filter((id) => pos[id] !== undefined);
  const fixed = new Set(queue);
  for (let guard = 0; queue.length > 0 && guard < 10000; guard++) {
    const id = queue.shift() as string;
    const r = rect(id);
    for (const other of Object.keys(pos).sort()) {
      if (other === id || fixed.has(other) && other !== id && resized.includes(other)) continue;
      if (!sizes.has(other)) continue;
      const o = rect(other);
      if (!intersects(r, o)) continue;
      pos[other] = { x: o.x, y: r.y + r.height + OVERLAP_STEP };
      moved[other] = pos[other];
      queue.push(other);
    }
  }
  return moved;
}

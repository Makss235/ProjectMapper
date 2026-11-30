// FR-B1.5 — layout helpers of the webview (pure functions).
import { describe, expect, it } from 'vitest';
import type { DiagramEdge } from '../../src/shared/diagram-model';
import { buildElkGraph, intersects, placeNewNodes, pushDownOverlaps, readElkResult, type Size } from '../../src/webview/canvas/placement';

const edges: DiagramEdge[] = [
  { id: 'inheritance:B->A', kind: 'inheritance', source: 'B', target: 'A' },
  { id: 'association:A->C#c', kind: 'association', source: 'A', target: 'C' },
  { id: 'self', kind: 'association', source: 'A', target: 'A' },
];

describe('placement', () => {
  it('builds a deterministic ELK graph with reversed inheritance', () => {
    const sizes = new Map<string, Size>([['C', { width: 10, height: 10 }], ['A', { width: 10.4, height: 20 }], ['B', { width: 10, height: 10 }]]);
    const g = buildElkGraph(sizes, edges);
    expect(g.children.map((c) => c.id)).toEqual(['A', 'B', 'C']);
    expect(g.edges).toEqual([
      { id: 'association:A->C#c', sources: ['A'], targets: ['C'] },
      { id: 'inheritance:B->A', sources: ['A'], targets: ['B'] },
    ]);
    expect(g.layoutOptions['elk.algorithm']).toBe('layered');
  });

  it('reads routes back in drawing direction', () => {
    const r = readElkResult({
      id: 'root', layoutOptions: {}, children: [{ id: 'A', width: 1, height: 1, x: 5, y: 6 }],
      edges: [{ id: 'inheritance:B->A', sources: ['A'], targets: ['B'], sections: [{ startPoint: { x: 0, y: 0 }, bendPoints: [{ x: 0, y: 5 }], endPoint: { x: 5, y: 5 } }] }],
    }, edges);
    expect(r.positions).toEqual({ A: { x: 5, y: 6 } });
    expect(r.routes['inheritance:B->A']).toEqual([{ x: 5, y: 5 }, { x: 0, y: 5 }, { x: 0, y: 0 }]);
  });

  it('places a new node relative to a saved neighbour, else to the right; no overlaps', () => {
    const sizes = new Map<string, Size>([['A', { width: 100, height: 50 }], ['B', { width: 100, height: 50 }], ['X', { width: 100, height: 50 }], ['C', { width: 100, height: 50 }]]);
    const saved = { A: { x: 1000, y: 1000 }, C: { x: 1000, y: 1200 } };
    const elk = { A: { x: 0, y: 0 }, B: { x: 0, y: 200 }, C: { x: 0, y: 100 }, X: { x: 0, y: 0 } };
    const placed = placeNewNodes(['B', 'X'], saved, elk, sizes, edges);
    // B is the subclass of A: saved(A) + (elk(B) − elk(A)) = (1000, 1200) → overlaps C → moved right.
    expect(placed.B).toEqual({ x: 1100, y: 1200 });
    expect(placed.X).toEqual({ x: 1160, y: 1000 });
    const all: Record<string, { x: number; y: number }> = { ...saved, ...placed };
    const ids = Object.keys(all);
    for (const a of ids) for (const b of ids) if (a < b) expect(intersects({ ...all[a], ...sizes.get(a)! }, { ...all[b], ...sizes.get(b)! })).toBe(false);
  });

  it('pushes overlapped nodes down after a resize (cascading)', () => {
    const sizes = new Map<string, Size>([['A', { width: 100, height: 300 }], ['B', { width: 100, height: 50 }], ['C', { width: 100, height: 50 }], ['D', { width: 100, height: 50 }]]);
    const moved = pushDownOverlaps(['A'], { A: { x: 0, y: 0 }, B: { x: 0, y: 100 }, C: { x: 0, y: 330 }, D: { x: 500, y: 0 } }, sizes);
    expect(moved).toEqual({ B: { x: 0, y: 320 }, C: { x: 0, y: 390 } });
  });
});

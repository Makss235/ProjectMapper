import { describe, expect, it } from 'vitest';
import type { DiagramEdge } from '../../src/shared/diagram-model';
import { placeEdgeLabels } from '../../src/webview/canvas/edges/edge-labels';
import { gridPositions, intersects, type Point, type Rect } from '../../src/webview/canvas/placement';
import { routeEdges } from '../../src/webview/canvas/routing';

const link = (source: string, target: string): DiagramEdge =>
  ({ id: `${source}->${target}`, source, target, kind: 'import' });
const box = (x: number, y: number, width = 80, height = 50): Rect => ({ x, y, width, height });

function expectClear(route: Point[] | undefined, boxes: Iterable<Rect>): void {
  expect(route?.length).toBeGreaterThanOrEqual(2);
  for (let i = 1; i < route!.length; i++) {
    const [a, b] = [route![i - 1], route![i]];
    expect(a.x === b.x || a.y === b.y).toBe(true);
    for (const r of boxes) {
      const crosses = a.x === b.x
        ? r.x < a.x && a.x < r.x + r.width && Math.min(a.y, b.y) < r.y + r.height && r.y < Math.max(a.y, b.y)
        : r.y < a.y && a.y < r.y + r.height && Math.min(a.x, b.x) < r.x + r.width && r.x < Math.max(a.x, b.x);
      expect(crosses).toBe(false);
    }
  }
}

describe('orthogonal routing', () => {
  const edge = link('a', 'b');
  const direct = [{ x: 80, y: 25 }, { x: 320, y: 25 }];

  it('detours around a third card on saved layouts and after drag or resize', () => {
    const boxes = new Map([['a', box(0, 0)], ['b', box(320, 0)], ['c', box(150, 100)]]);
    const preferred = { [edge.id]: direct };
    expect(routeEdges(boxes, [edge], preferred)[edge.id]).toEqual(direct);
    boxes.set('c', box(150, 0, 100, 105));

    for (const route of [
      routeEdges(boxes, [edge])[edge.id],
      routeEdges(boxes, [edge], preferred, preferred)[edge.id],
    ]) {
      expect(route).not.toEqual(direct);
      expectClear(route, boxes.values());
    }
  });

  it('reattaches a moved endpoint without sending either direction through a card', () => {
    const boxes = new Map([['a', box(0, 0)], ['b', box(320, 0)], ['c', box(145, -10, 95, 170)]]);
    const reverse = link('b', 'a');
    let routes = routeEdges(boxes, [edge, reverse]);
    for (const route of Object.values(routes)) expectClear(route, boxes.values());
    expect(routes[edge.id][0]).not.toEqual(routes[reverse.id].at(-1));
    boxes.set('b', box(290.25, 180.25));
    routes = routeEdges(boxes, [edge, reverse], {}, routes);
    expectClear(routes[edge.id], boxes.values());
    expectClear(routes[reverse.id], boxes.values());
    expect(routes[edge.id].at(-1)!.y).toBeGreaterThanOrEqual(180.25);
  });

  it('uses a narrow free channel when there is no room for the normal clearance', () => {
    const boxes = new Map([
      ['a', box(100, 120)], ['b', box(350, 120)],
      ['top', box(0, 0, 280, 116)], ['bottom', box(0, 174, 280, 116)],
      ['left', box(0, 113, 96, 64)],
    ]);
    expectClear(routeEdges(boxes, [edge])[edge.id], boxes.values());
  });

  it('does not draw a line through overlapping cards when all exits are covered', () => {
    const boxes = new Map([['a', box(0, 0)], ['b', box(320, 0)], ['cover', box(-20, -20, 130, 100)]]);
    expect(routeEdges(boxes, [edge])[edge.id]).toBeUndefined();
  });

  it('keeps a straight approach to the arrow when there is room', () => {
    const boxes = new Map([['a', box(0, 0)], ['b', box(320, 105)], ['c', box(140, 50)]]);
    const route = routeEdges(boxes, [edge])[edge.id];
    expectClear(route, boxes.values());
    const [bend, tip] = route.slice(-2);
    expect(Math.abs(bend.x - tip.x) + Math.abs(bend.y - tip.y)).toBeGreaterThanOrEqual(22);
  });

  it('places vertical names alongside their tracks and keeps each UML multiplicity at its arrow', () => {
    const a = { ...link('a', 'b'), kind: 'association' as const, label: 'request', multiplicity: '0..1' };
    const b = { ...link('a', 'c'), kind: 'association' as const, label: 'request', multiplicity: '1' };
    const labels = placeEdgeLabels(new Map(), [a, b], {
      [a.id]: [{ x: 100, y: 0 }, { x: 100, y: 140 }],
      [b.id]: [{ x: 115, y: 0 }, { x: 115, y: 140 }],
    });
    expect(labels[a.id]).toMatchObject({ name: { text: 'request', vertical: true }, multiplicity: { text: '0..1', vertical: false } });
    expect(labels[b.id]).toMatchObject({ name: { text: 'request', vertical: true }, multiplicity: { text: '1', vertical: false } });
    expect(labels[a.id].multiplicity!.y).toBeGreaterThan(110);
    expect(labels[b.id].multiplicity!.y).toBeGreaterThan(110);
    expect(intersects(labels[a.id].name!, labels[b.id].name!)).toBe(false);
  });

  it('separates preferred arrowheads that would land less than one marker apart', () => {
    const first = link('a', 'target');
    const second = link('b', 'target');
    const boxes = new Map([['a', box(0, 0)], ['b', box(150, 0)], ['target', box(10, 150, 220)]]);
    const routes = routeEdges(boxes, [first, second], {
      [first.id]: [{ x: 60, y: 50 }, { x: 60, y: 150 }],
      [second.id]: [{ x: 170, y: 50 }, { x: 170, y: 90 }, { x: 65, y: 90 }, { x: 65, y: 150 }],
    });
    expectClear(routes[first.id], boxes.values());
    expectClear(routes[second.id], boxes.values());
    const a = routes[first.id].at(-1)!;
    const b = routes[second.id].at(-1)!;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(15 - 0.0001);
  });

  it('leaves channels between unusually tall or wide cards in the fallback grid', () => {
    const sizes = new Map([['a', box(0, 0, 440, 520)], ['b', box(0, 0)], ['c', box(0, 0)]]);
    const positions = gridPositions(sizes);
    expect(positions.b.x).toBeGreaterThan(sizes.get('a')!.width);
    expect(positions.c.y).toBeGreaterThan(sizes.get('a')!.height);
  });
});

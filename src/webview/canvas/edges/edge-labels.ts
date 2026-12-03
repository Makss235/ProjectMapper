import type { DiagramEdge } from '../../../shared/diagram-model';
import { intersects, type Point, type Rect } from '../placement';
import { crossesRect, segmentsOf } from '../routing';

export interface EdgeLabel extends Rect {
  text: string;
  vertical?: boolean;
}

export interface EdgeLabels {
  name?: EdgeLabel;
  multiplicity?: EdgeLabel;
}

const TEXT_HEIGHT = 12;
const textWidth = (text: string): number => Math.ceil(text.length * 7);
const beside = (text: string, p: Point, horizontal: boolean, side: number, vertical = false): EdgeLabel => {
  const width = vertical ? TEXT_HEIGHT : textWidth(text);
  const height = vertical ? textWidth(text) : TEXT_HEIGHT;
  return {
    x: p.x - width / 2 + (horizontal ? 0 : side * (width / 2 + 5)),
    y: p.y - height / 2 + (horizontal ? side * (height / 2 + 5) : 0),
    width, height, text, vertical,
  };
};

/** Reserve the arrow end for its multiplicity, then look for room to name the relation along its route. */
export function placeEdgeLabels(
  boxes: ReadonlyMap<string, Rect>, edges: readonly DiagramEdge[], routes: Readonly<Record<string, Point[]>>,
): Record<string, EdgeLabels> {
  const occupied = [...boxes.values()];
  const lines = Object.values(routes).flatMap(segmentsOf);
  const result: Record<string, EdgeLabels> = {};
  const fits = (label: EdgeLabel): boolean => {
    const area = { x: label.x - 2, y: label.y - 2, width: label.width + 4, height: label.height + 4 };
    return !occupied.some((r) => intersects(area, r)) && !lines.some((line) => crossesRect(line, area));
  };
  const place = (id: string, kind: keyof EdgeLabels, options: EdgeLabel[]): void => {
    const label = options.find(fits);
    if (!label) return;
    occupied.push(label);
    result[id] = { ...result[id], [kind]: label };
  };
  for (const edge of edges) {
    const text = edge.multiplicity;
    const tip = routes[edge.id]?.at(-1);
    const previous = routes[edge.id]?.at(-2);
    if (!text || !tip || !previous) continue;
    const horizontal = tip.y === previous.y;
    const axis = horizontal ? 'x' : 'y';
    const extent = Math.abs(previous[axis] - tip[axis]);
    const sign = Math.sign(previous[axis] - tip[axis]);
    const near = (horizontal ? textWidth(text) : TEXT_HEIGHT) / 2 + 6;
    const options: EdgeLabel[] = [];
    for (const setback of [near, near + 8, near + 16]) {
      if (setback > extent) continue;
      const p = { ...tip, [axis]: tip[axis] + sign * setback };
      for (const side of [-1, 1]) options.push(beside(text, p, horizontal, side));
    }
    place(edge.id, 'multiplicity', options);
  }
  for (const edge of edges) {
    const route = routes[edge.id];
    if (!edge.label || !route) continue;
    const text = edge.label.length > 31 ? `${edge.label.slice(0, 30)}…` : edge.label;
    const inset = textWidth(text) / 2 + 4;
    const legs = segmentsOf(route).sort((a, b) => (b.to - b.from) - (a.to - a.from));
    const options: EdgeLabel[] = [];
    for (const leg of legs) {
      const free = leg.to - leg.from - 2 * inset;
      if (free < 0) continue;
      const horizontal = leg.axis === 'x';
      for (const fraction of [0.5, 0.3, 0.7, 0.15, 0.85, 0, 1]) {
        const along = leg.from + inset + free * fraction;
        const p = horizontal ? { x: along, y: leg.line } : { x: leg.line, y: along };
        for (const side of [-1, 1]) options.push(beside(text, p, horizontal, side, !horizontal));
      }
    }
    // A short vertical run can still own a name to its side when the rotated text will not fit.
    for (const leg of legs) {
      if (leg.axis !== 'y' || leg.to - leg.from < 24) continue;
      const p = { x: leg.line, y: (leg.from + leg.to) / 2 };
      for (const side of [-1, 1]) options.push(beside(text, p, false, side));
    }
    place(edge.id, 'name', options);
  }
  return result;
}

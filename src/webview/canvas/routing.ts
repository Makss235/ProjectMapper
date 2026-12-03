import type { DiagramEdge } from '../../shared/diagram-model';
import { boundsOf, intersects, type Point, type Rect } from './placement';

type Axis = 'x' | 'y';
type Routes = Record<string, Point[]>;

const CLEARANCE = 10;
const ARROW_LEAD = 22;
const ARROW_GAP = 15;
const EPSILON = 0.0001;
const BEND_COST = 24;
const CROSSING_COST = 100;
const LANE_GAP = 8;
const DIRECTIONS = [0, 1, 2, 3] as const;
const otherAxis = (axis: Axis): Axis => axis === 'x' ? 'y' : 'x';
const extent = (r: Rect, axis: Axis): number => axis === 'x' ? r.width : r.height;
const center = (r: Rect, axis: Axis): number => r[axis] + extent(r, axis) / 2;
const distance = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const compareIds = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

interface Segment {
  axis: Axis;
  line: number;
  from: number;
  to: number;
}

function segment(a: Point, b: Point): Segment | undefined {
  if (a.x === b.x && a.y === b.y) return undefined;
  if (a.x !== b.x && a.y !== b.y) return undefined;
  const axis = a.x === b.x ? 'y' : 'x';
  return { axis, line: a[otherAxis(axis)], from: Math.min(a[axis], b[axis]), to: Math.max(a[axis], b[axis]) };
}

export function crossesRect(s: Segment, r: Rect): boolean {
  const across = otherAxis(s.axis);
  return r[across] + EPSILON < s.line && s.line < r[across] + extent(r, across) - EPSILON
    && s.from < r[s.axis] + extent(r, s.axis) - EPSILON && r[s.axis] + EPSILON < s.to;
}

function onBorder(p: Point, r: Rect): boolean {
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  return ((p.x === r.x || p.x === right) && p.y >= r.y && p.y <= bottom)
    || ((p.y === r.y || p.y === bottom) && p.x >= r.x && p.x <= right);
}

function clearRoute(route: readonly Point[] | undefined, source: Rect, target: Rect, boxes: readonly Rect[]): route is readonly Point[] {
  if (!route || route.length < 2 || !onBorder(route[0], source) || !onBorder(route[route.length - 1], target)) return false;
  for (let i = 1; i < route.length; i++) {
    const s = segment(route[i - 1], route[i]);
    if (!s || boxes.some((r) => crossesRect(s, r))) return false;
  }
  return true;
}

function extendArrow(route: Point[]): Point[] {
  const end = route.at(-1)!;
  const bend = route.at(-2)!;
  const lead = distance(end, bend);
  if (lead >= ARROW_LEAD || route.length < 4) return route;
  const axis = end.x === bend.x ? 'y' : 'x';
  const position = end[axis] + Math.sign(bend[axis] - end[axis]) * ARROW_LEAD;
  const points = route.slice();
  points[points.length - 2] = { ...bend, [axis]: position };
  points[points.length - 3] = { ...points[points.length - 3], [axis]: position };
  return simplify(points);
}

// Keep ELK's attachment side while snapping tiny rounding differences back to the measured border.
function snapRoute(route: readonly Point[], source: Rect, target: Rect): Point[] {
  const points = route.map((p) => ({ ...p }));
  for (const [end, next, box] of [[0, 1, source], [points.length - 1, points.length - 2, target]] as const) {
    const s = segment(points[end], points[next]);
    if (!s) continue;
    const p = points[end];
    const a = box[s.axis];
    const b = a + extent(box, s.axis);
    if (Math.abs(p[s.axis] - a) <= 1) p[s.axis] = a;
    else if (Math.abs(p[s.axis] - b) <= 1) p[s.axis] = b;
  }
  return points;
}

function simplify(points: readonly Point[]): Point[] {
  const filtered: Point[] = [];
  for (const p of points) {
    const prev = filtered.at(-1);
    if (prev?.x === p.x && prev.y === p.y) continue;
    const before = filtered.at(-2);
    if (prev && before && distance(before, p) === distance(before, prev) + distance(prev, p)
      && (before.x === prev.x && prev.x === p.x || before.y === prev.y && prev.y === p.y)) filtered.pop();
    filtered.push(p);
  }
  return filtered;
}

const inflate = (r: Rect, pad: number): Rect =>
  ({ x: r.x - pad, y: r.y - pad, width: r.width + 2 * pad, height: r.height + 2 * pad });

interface Incident {
  id: string;
  neighbour: Rect;
}

interface Port {
  anchor: Point;
  lead: Point;
  axis: Axis;
  sign: number;
  penalty: number;
}

function ports(box: Rect, other: Rect, incident: readonly Incident[], id: string, clearance: number, leadLength: number, obstacles: readonly Rect[], arrivals: readonly Point[] = []): Port[] {
  const result: Port[] = [];
  for (const axis of ['x', 'y'] as const) {
    const across = otherAxis(axis);
    const order = [...incident].sort((a, b) => center(a.neighbour, across) - center(b.neighbour, across) || compareIds(a.id, b.id));
    const slot = order.findIndex((e) => e.id === id);
    const available = extent(box, across);
    const inset = Math.min(12, available / 4);
    const step = Math.min(ARROW_GAP + 1, (available - 2 * inset) / Math.max(1, order.length - 1));
    const offset = (slot - (order.length - 1) / 2) * step;
    for (const sign of [-1, 1]) {
      const maxOffset = available / 2 - inset;
      const alternatives = arrivals.length ? [offset, ...arrivals.flatMap((p) => {
        const relative = p[across] - center(box, across);
        return [relative - ARROW_GAP, relative + ARROW_GAP];
      }), -maxOffset, maxOffset].sort((a, b) => Math.abs(a - offset) - Math.abs(b - offset)) : [offset];
      for (const candidate of alternatives) {
        if (Math.abs(candidate) > maxOffset + EPSILON) continue;
        const anchor = { x: center(box, 'x'), y: center(box, 'y') };
        anchor[axis] = sign < 0 ? box[axis] : box[axis] + extent(box, axis);
        anchor[across] += candidate;
        if (!arrowHasRoom(anchor, arrivals)) continue;
        const lead = { ...anchor, [axis]: anchor[axis] + sign * leadLength };
        const stub = segment(anchor, lead);
        if (!stub || obstacles.some((r) => r !== box && crossesRect(stub, inflate(r, clearance)))) continue;
        const facesOther = sign * (center(other, axis) - center(box, axis)) > 0;
        result.push({ anchor, lead, axis, sign, penalty: (facesOther ? 0 : BEND_COST) + Math.abs(candidate - offset) * 0.3 });
        break;
      }
    }
  }
  return result;
}

interface QueueItem {
  state: number;
  cost: number;
  estimate: number;
}

class RouteQueue {
  private readonly items: QueueItem[] = [];

  push(item: QueueItem): void {
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].estimate <= item.estimate) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }

  pop(): QueueItem | undefined {
    const first = this.items[0];
    const last = this.items.pop();
    if (!last || !this.items.length) return first;
    let i = 0;
    while (2 * i + 1 < this.items.length) {
      let child = 2 * i + 1;
      if (child + 1 < this.items.length && this.items[child + 1].estimate < this.items[child].estimate) child++;
      if (this.items[child].estimate >= last.estimate) break;
      this.items[i] = this.items[child];
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

/** Reuse clear runs, but charge for sharing a track or crossing an already routed line. */
function trafficCost(step: Segment, traffic: readonly Segment[]): number {
  let cost = 0;
  for (const used of traffic) {
    if (step.axis === used.axis) {
      if (Math.abs(used.line - step.line) >= 4) continue;
      const overlap = Math.min(used.to, step.to) - Math.max(used.from, step.from);
      if (overlap > 0) cost += overlap * (used.line === step.line ? 7 : 2);
    } else if (step.from <= used.line && used.line < step.to && used.from < step.line && step.line < used.to) {
      cost += CROSSING_COST;
    }
  }
  return cost;
}

export function segmentsOf(points: readonly Point[]): Segment[] {
  const result: Segment[] = [];
  for (let i = 1; i < points.length; i++) {
    const s = segment(points[i - 1], points[i]);
    if (s) result.push(s);
  }
  return result;
}

export function routeCongestion(routes: Routes): number {
  const traffic: Segment[] = [];
  let score = 0;
  for (const route of Object.values(routes)) {
    const steps = segmentsOf(simplify(route));
    for (const step of steps) score += trafficCost(step, traffic);
    traffic.push(...steps);
    score += Math.max(0, steps.length - 1) * 2;
  }
  return score;
}

function tracks(axis: Axis, area: Rect, obstacles: readonly Rect[], terminals: readonly Port[]): number[] {
  const start = area[axis];
  const end = start + extent(area, axis);
  const centered = center(area, axis);
  const values = [start, end, centered - LANE_GAP, centered, centered + LANE_GAP];
  for (const r of obstacles) values.push(r[axis], r[axis] + extent(r, axis));
  for (const port of terminals) values.push(port.lead[axis]);
  return [...new Set(values.filter((v) => v >= start && v <= end))].sort((a, b) => a - b);
}

/** A* over orthogonal visibility lines. A state retains its incoming axis to price bends. */
function search(area: Rect, obstacles: readonly Rect[], sources: readonly Port[], targets: readonly Port[], traffic: readonly Segment[]): Point[] | undefined {
  if (!sources.length || !targets.length) return undefined;
  const terminals = [...sources, ...targets];
  const xs = tracks('x', area, obstacles, terminals);
  const ys = tracks('y', area, obstacles, terminals);
  const nx = xs.length;
  const cells = nx * ys.length;
  const cellOf = (p: Point): number => xs.indexOf(p.x) + ys.indexOf(p.y) * nx;
  const axisOf = (state: number): Axis => state % 2 === 0 ? 'x' : 'y';
  const pointOf = (cell: number): Point => ({ x: xs[cell % nx], y: ys[Math.floor(cell / nx)] });
  const stateOf = (cell: number, axis: Axis): number => cell * 2 + (axis === 'x' ? 0 : 1);
  const targetCells = new Map<number, Port[]>();
  for (const port of targets) {
    const cell = cellOf(port.lead);
    targetCells.set(cell, [...(targetCells.get(cell) ?? []), port]);
  }
  const startStates = new Map<number, Port>();
  const costs = new Float64Array(cells * 2).fill(Infinity);
  const previous = new Int32Array(cells * 2).fill(-1);
  // Cache segment prices once, so both search directions see the same clearance and congestion.
  const stepPrices = new Float64Array(cells * 2).fill(-1);
  const queue = new RouteQueue();
  const steps = [-1, 1, -nx, nx];
  const add = (cell: number, axis: Axis, cost: number, from: number): void => {
    const state = stateOf(cell, axis);
    if (cost >= costs[state]) return;
    costs[state] = cost;
    previous[state] = from;
    const p = pointOf(cell);
    const remaining = Math.min(...targets.map((t) => distance(p, t.lead) + distance(t.lead, t.anchor) + t.penalty));
    queue.push({ state, cost, estimate: cost + remaining });
  };
  for (const port of sources) {
    const cell = cellOf(port.lead);
    startStates.set(stateOf(cell, port.axis), port);
    add(cell, port.axis, distance(port.anchor, port.lead) + port.penalty, -1);
  }
  let best: { state: number; cost: number; target: Port } | undefined;
  for (let item = queue.pop(); item; item = queue.pop()) {
    if (item.estimate >= (best?.cost ?? Infinity)) break;
    if (item.cost !== costs[item.state]) continue;
    const cell = Math.floor(item.state / 2);
    const p = pointOf(cell);
    const axis = axisOf(item.state);
    for (const target of targetCells.get(cell) ?? []) {
      const from = previous[item.state];
      if (from >= 0 && axis === target.axis) {
        const incoming = pointOf(Math.floor(from / 2));
        if ((incoming[axis] - p[axis]) * target.sign < 0) continue;
      }
      const cost = item.cost + target.penalty + distance(target.anchor, target.lead) + (target.axis === axis ? 0 : BEND_COST);
      if (cost < (best?.cost ?? Infinity)) best = { state: item.state, cost, target };
    }
    for (const dir of DIRECTIONS) {
      if (dir === 0 && cell % nx === 0 || dir === 1 && cell % nx === nx - 1 || dir === 2 && cell < nx || dir === 3 && cell >= cells - nx) continue;
      const next = cell + steps[dir];
      const nextAxis = dir < 2 ? 'x' : 'y';
      const start = previous[item.state] < 0 ? startStates.get(item.state) : undefined;
      if (start && start.axis === nextAxis && (dir % 2 === 0 ? -1 : 1) !== start.sign) continue;
      const key = stateOf(Math.min(cell, next), nextAxis);
      if (stepPrices[key] < 0) {
        const q = pointOf(next);
        const step = segment(p, q)!;
        stepPrices[key] = obstacles.some((r) => crossesRect(step, r)) ? Infinity : distance(p, q) + trafficCost(step, traffic);
      }
      add(next, nextAxis, item.cost + stepPrices[key] + (nextAxis === axis ? 0 : BEND_COST), item.state);
    }
  }
  if (!best) return undefined;
  const route: Point[] = [best.target.anchor];
  let state = best.state;
  while (previous[state] !== -1) {
    route.push(pointOf(Math.floor(state / 2)));
    state = previous[state];
  }
  route.push(pointOf(Math.floor(state / 2)), startStates.get(state)!.anchor);
  return simplify(route.reverse());
}

interface Link { edge: DiagramEdge; source: Rect; target: Rect }

function arrowHasRoom(tip: Point, arrivals: readonly Point[]): boolean {
  return arrivals.every((other) => Math.hypot(tip.x - other.x, tip.y - other.y) >= ARROW_GAP - EPSILON);
}

export function routeEdges(boxes: ReadonlyMap<string, Rect>, edges: readonly DiagramEdge[], preferred: Routes = {}, previous: Routes = {}, improve = false): Routes {
  const obstacles = [...boxes.values()];
  const bounds = boundsOf(obstacles);
  if (!bounds) return {};
  const allBounds = inflate(bounds, 36);
  const incident = new Map<string, Incident[]>();
  const pending: Link[] = [];
  const links: Link[] = [];
  const routes: Routes = {};
  const traffic: Segment[] = [];
  const tips = new Map<string, Map<string, Point>>();
  const arrivals = (edge: DiagramEdge): Point[] =>
    [...(tips.get(edge.target) ?? [])].flatMap(([id, point]) => id === edge.id ? [] : [point]);
  const reserveArrow = (edge: DiagramEdge, points: readonly Point[]): void => {
    if (!tips.has(edge.target)) tips.set(edge.target, new Map());
    tips.get(edge.target)?.set(edge.id, points.at(-1)!);
  };
  const accept = (edge: DiagramEdge, points: Point[]): void => {
    routes[edge.id] = points;
    traffic.push(...segmentsOf(points));
    reserveArrow(edge, points);
  };
  for (const edge of edges) {
    const source = boxes.get(edge.source);
    const target = boxes.get(edge.target);
    if (!source || !target || source === target) continue;
    const link = { edge, source, target };
    links.push(link);
    for (const [id, neighbour] of [[edge.source, target], [edge.target, source]] as const) {
      if (!incident.has(id)) incident.set(id, []);
      incident.get(id)?.push({ id: edge.id, neighbour });
    }
    const candidate = preferred[edge.id];
    const placed = candidate && simplify(snapRoute(simplify(candidate), source, target));
    const extended = placed && placed.length >= 2 ? extendArrow(placed) : undefined;
    const saved = previous[edge.id];
    const reserved = arrivals(edge);
    if (clearRoute(extended, source, target, obstacles) && distance(extended.at(-2)!, extended.at(-1)!) >= ARROW_LEAD && arrowHasRoom(extended.at(-1)!, reserved)) accept(edge, extended);
    else if (clearRoute(saved, source, target, obstacles) && arrowHasRoom(saved.at(-1)!, reserved)) accept(edge, saved);
    else if (!improve && clearRoute(placed, source, target, obstacles) && arrowHasRoom(placed.at(-1)!, reserved)) accept(edge, placed);
    else pending.push(link);
  }
  const findRoute = ({ edge, source, target }: Link, occupied: readonly Segment[], reserved: readonly Point[]): Point[] | undefined => {
    const near = inflate(boundsOf([source, target])!, 128);
    for (const [area, clearance, lead] of [[near, CLEARANCE, ARROW_LEAD], [allBounds, CLEARANCE, ARROW_LEAD], [allBounds, 0, 10]] as const) {
      const inflated = obstacles.map((r) => inflate(r, clearance)).filter((r) => intersects(area, r));
      const sourcePorts = ports(source, target, incident.get(edge.source) ?? [], edge.id, clearance, lead, obstacles);
      const targetPorts = ports(target, source, incident.get(edge.target) ?? [], edge.id, clearance, lead, obstacles, reserved);
      const usedTracks = occupied.filter((s) => crossesRect(s, area));
      const route = search(area, inflated, sourcePorts, targetPorts, usedTracks);
      if (clearRoute(route, source, target, obstacles)) return route;
    }
    return undefined;
  };
  // Short links reserve direct channels first, with stable tie-breaking by edge id.
  pending.sort((a, b) => distance(a.source, a.target) - distance(b.source, b.target) || compareIds(a.edge.id, b.edge.id));
  for (const link of pending) {
    const { edge, source, target } = link;
    const fallback = preferred[edge.id] && simplify(snapRoute(simplify(preferred[edge.id]), source, target));
    const reserved = arrivals(edge);
    const newRoute = findRoute(link, traffic, reserved);
    if (newRoute) accept(edge, newRoute);
    else if (clearRoute(fallback, source, target, obstacles)) accept(edge, fallback);
    else if (clearRoute(previous[edge.id], source, target, obstacles)) accept(edge, previous[edge.id]);
    else if (reserved.length) {
      const crowdedRoute = findRoute(link, traffic, []);
      if (crowdedRoute) accept(edge, crowdedRoute);
    }
  }
  // Revisit the most congested links once after ELK placement. The bounded second pass
  // can trade a short detour for fewer crossings, without changing any card coordinates.
  if (improve && links.length >= 8 && links.length <= 120) {
    const segments = new Map(Object.entries(routes).map(([id, path]) => [id, segmentsOf(path)]));
    const others = (id: string): Segment[] => [...segments].flatMap(([other, parts]) => id === other ? [] : parts);
    const congestion = (parts: readonly Segment[], occupied: readonly Segment[]): number =>
      parts.reduce((total, step) => total + trafficCost(step, occupied), 0);
    const cost = (parts: readonly Segment[], occupied: readonly Segment[]): number =>
      congestion(parts, occupied) + parts.reduce((total, step) => total + step.to - step.from + BEND_COST, 0);
    const candidates = links.filter(({ edge }) => segments.has(edge.id)).map((link) => ({
      link, congestion: congestion(segments.get(link.edge.id)!, others(link.edge.id)),
    })).sort((a, b) => b.congestion - a.congestion || compareIds(a.link.edge.id, b.link.edge.id));
    for (const { link } of candidates.filter((c) => c.congestion >= CROSSING_COST).slice(0, 14)) {
      const id = link.edge.id;
      const occupied = others(id);
      const old = segments.get(id)!;
      const path = findRoute(link, occupied, arrivals(link.edge));
      if (!path) continue;
      const next = segmentsOf(path);
      if (congestion(next, occupied) < congestion(old, occupied) && cost(next, occupied) < cost(old, occupied)) {
        routes[id] = path;
        segments.set(id, next);
        reserveArrow(link.edge, path);
      }
    }
  }
  return routes;
}

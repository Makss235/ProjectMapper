// FR-B1.5 — client of the ELK worker. The worker is created from its URI; if the webview does not
// allow that (cross-origin resource URI), it is created from a Blob with the fetched script text.
import ELK, { type ElkNode as ElkNodeInput } from 'elkjs/lib/elk-api.js';
import type { DiagramEdge } from '../../shared/diagram-model';
import { boundsOf, buildElkGraph, readElkResult, type ElkGraph, type LayoutResult, type Size } from './placement';
import { routeCongestion, routeEdges } from './routing';

const LAYOUT_TIMEOUT_MS = 20000;
const MAX_COMPARED_EDGES = 120;
const ALTERNATE_LAYOUTS: readonly Record<string, string>[] = [
  { 'elk.randomSeed': '2' },
  { 'elk.randomSeed': '25', 'elk.layered.nodePlacement.strategy': 'LINEAR_SEGMENTS' },
];
type ElkClient = InstanceType<typeof ELK>;
let elkPromise: Promise<ElkClient> | undefined;

async function createWorker(): Promise<Worker> {
  const uri = document.body.dataset.workerUri;
  if (!uri) throw new Error('layout worker URI is missing');
  try {
    return new Worker(uri);
  } catch {
    const text = await fetch(uri).then((r) => {
      if (!r.ok) throw new Error(`cannot load the layout worker: ${r.status}`);
      return r.text();
    });
    return new Worker(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })));
  }
}

function layoutScore(result: LayoutResult, sizes: ReadonlyMap<string, Size>): number {
  const boxes = Object.entries(result.positions).map(([id, p]) => ({ ...p, ...sizes.get(id)! }));
  const bounds = boundsOf(boxes);
  return routeCongestion(result.routes) + (bounds ? Math.max(bounds.width, bounds.height) * 0.6 : 0);
}

function getElk(): Promise<ElkClient> {
  elkPromise ??= createWorker().then(
    (worker) => new ELK({ workerFactory: () => worker }),
    (err: unknown) => {
      elkPromise = undefined;
      throw err;
    },
  );
  return elkPromise;
}

export async function runLayout(sizes: ReadonlyMap<string, Size>, edges: readonly DiagramEdge[]): Promise<LayoutResult> {
  const graph = buildElkGraph(sizes, edges);
  if (graph.children.length === 0) return { positions: {}, routes: {} };
  const elk = await getElk();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      elkPromise = undefined;
      elk.terminateWorker();
      reject(new Error('layout timeout'));
    }, LAYOUT_TIMEOUT_MS);
  });
  try {
    const layout = async (options: Record<string, string> = {}): Promise<LayoutResult> => {
      const input = { ...graph, layoutOptions: { ...graph.layoutOptions, ...options } } as unknown as ElkNodeInput;
      const result = readElkResult(await elk.layout(input) as unknown as ElkGraph, edges);
      const boxes = new Map(Object.entries(result.positions).map(([id, p]) => [id, { ...p, ...sizes.get(id)! }]));
      return { ...result, routes: routeEdges(boxes, edges, result.routes, {}, graph.edges.length <= MAX_COMPARED_EDGES) };
    };
    const bestLayout = async (): Promise<LayoutResult> => {
      let best = await layout();
      if (graph.edges.length < graph.children.length || graph.edges.length > MAX_COMPARED_EDGES) return best;
      for (const options of ALTERNATE_LAYOUTS) {
        const candidate = await layout(options).catch(() => undefined);
        if (candidate && layoutScore(candidate, sizes) < layoutScore(best, sizes)) best = candidate;
      }
      return best;
    };
    return await Promise.race([bestLayout(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

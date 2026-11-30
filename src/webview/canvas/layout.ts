// FR-B1.5 — client of the ELK worker. The worker is created from its URI; if the webview does not
// allow that (cross-origin resource URI), it is created from a Blob with the fetched script text.
import ELK, { type ElkNode as ElkNodeInput } from 'elkjs/lib/elk-api.js';
import type { DiagramEdge } from '../../shared/diagram-model';
import { buildElkGraph, readElkResult, type ElkGraph, type LayoutResult, type Size } from './placement';

const LAYOUT_TIMEOUT_MS = 20000;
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
    const result = await Promise.race([elk.layout(graph as unknown as ElkNodeInput) as unknown as Promise<ElkGraph>, timeout]);
    return readElkResult(result, edges);
  } finally {
    clearTimeout(timer);
  }
}

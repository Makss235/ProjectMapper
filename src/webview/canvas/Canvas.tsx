// Canvas (React Flow + ELK). FR-B1.5: layout only for nodes without a saved position, new nodes
// placed next to their neighbours, resized nodes push overlapped ones down, camera is kept on
// updates. FR-B1.3: semantic zoom (wheel / pinch only) is reported to the App.
import {
  applyNodeChanges, MiniMap, ReactFlow, useReactFlow, type Edge, type Node, type NodeChange, type Viewport,
} from '@xyflow/react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { DiagramModel, DiagramNode, Positions } from '../../shared/diagram-model';
import type { FQN } from '../../shared/ir';
import { t } from '../l10n';
import { CanvasContext, type CanvasActions, type NodeData } from './context';
import { RoutedEdge, type EdgeData } from './edges/RoutedEdge';
import { runLayout } from './layout';
import { MarkerDefs } from './markers';
import { CardNode } from './nodes/CardNode';
import { ClassNode } from './nodes/ClassNode';
import { ExternalNode, MissingNode } from './nodes/SmallNodes';
import { placeNewNodes, pushDownOverlaps, type Point, type Size } from './placement';
import { logToExtension } from '../vscode-api';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 2.5;
export const SEMANTIC_ZOOM_IN = 2.0;
export const SEMANTIC_ZOOM_LOCK_MS = 600;
const SAVE_DEBOUNCE_MS = 500;
const FADE_MS = 200;
const FIT_PADDING = 0.15;

const nodeTypes = { card: CardNode, uml: ClassNode, external: ExternalNode, missing: MissingNode };
const edgeTypes = { routed: RoutedEdge };

type FlowNode = Node<NodeData>;

function flowType(n: DiagramNode): keyof typeof nodeTypes {
  switch (n.kind) {
    case 'package':
    case 'module':
      return 'card';
    case 'external':
      return 'external';
    case 'missing':
      return 'missing';
    default:
      return 'uml';
  }
}

export interface Geometry {
  nodes: Array<{ node: DiagramNode; x: number; y: number; width: number; height: number }>;
  routes: Record<string, Point[]>;
}

export interface CanvasHandle {
  fitView(): void;
  zoomIn(): void;
  zoomOut(): void;
  getViewport(): Viewport;
  setViewport(v: Viewport): void;
  setZoom(zoom: number): void;
  relayout(): void;
  descendTarget(): DiagramNode | undefined;
  lockSemanticZoom(): void;
  geometry(): Geometry;
}

interface Pending {
  full: boolean;
  newIds: string[];
  reset: boolean;
  restore?: Viewport;
  focus?: FQN;
}

export interface CanvasProps {
  model: DiagramModel;
  /** Changes on every `diagram/show` (a new scope or a re-show), not on `diagram/update`. */
  showToken: number;
  savedPositions: Positions;
  resetViewport: boolean;
  restoreViewport?: Viewport;
  focus?: FQN;
  focusToken: number;
  actions: CanvasActions;
  semanticZoom: boolean;
  onPositions(positions: Positions): void;
  onViewport(v: Viewport): void;
  onSemanticZoom(direction: 'in' | 'out', node?: DiagramNode): void;
  onLayoutError(message: string | null): void;
  onFocusDone(fqn: FQN): void;
  /** Called with the positions of a full ELK layout (compare mode lays out the union once). */
  onLayout?: (positions: Positions) => void;
  editMode: boolean;
  /** Edit mode: a connection from a subclass handle to a base class (FR-C1.2 addBase). */
  onConnect(source: string, target: string): void;
}

function nodeOfMember(model: DiagramModel, fqn: FQN): DiagramNode | undefined {
  return model.nodes.find((n) => n.fqn === fqn && n.kind !== 'module-functions') ?? model.nodes.find((n) => n.members?.some((m) => m.id === fqn) || n.chips?.some((c) => c.id === fqn));
}

export const Canvas = forwardRef<CanvasHandle, CanvasProps>(function Canvas(props, ref) {
  const rf = useReactFlow<FlowNode, Edge<EdgeData>>();
  const [nodes, setNodes] = useState<FlowNode[]>([]);
  const [routes, setRoutes] = useState<Record<string, Point[]>>({});
  const layoutPos = useRef<Record<string, Point>>({});
  const pending = useRef<Pending | undefined>(undefined);
  const layoutRunning = useRef(false);
  const sizes = useRef(new Map<string, Size>());
  const fitZoom = useRef(1);
  const lockUntil = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastToken = useRef(-1);
  const removing = useRef(new Set<string>());
  const propsRef = useRef(props);
  propsRef.current = props;

  const savePositionsSoon = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const positions: Positions = {};
      for (const n of rf.getNodes()) if (!n.className?.includes('pm-pending') && !removing.current.has(n.id)) positions[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
      propsRef.current.onPositions(positions);
    }, SAVE_DEBOUNCE_MS);
  }, [rf]);

  const fit = useCallback((duration = 0) => {
    void rf.fitView({ padding: FIT_PADDING, duration, maxZoom: 1.5 }).then(() => {
      fitZoom.current = rf.getViewport().zoom;
    });
    fitZoom.current = rf.getViewport().zoom;
  }, [rf]);

  // ── diagram/show and diagram/update ──────────────────────────────────────
  useEffect(() => {
    const { model, savedPositions, showToken, resetViewport, restoreViewport, focus } = props;
    const isShow = showToken !== lastToken.current;
    lastToken.current = showToken;
    if (isShow) {
      removing.current.clear();
      layoutPos.current = {};
      setRoutes({});
      const missing = model.nodes.filter((n) => !savedPositions[n.id]).map((n) => n.id);
      const full = missing.length === model.nodes.length;
      pending.current = { full, newIds: missing, reset: resetViewport, restore: restoreViewport, focus };
      setNodes(model.nodes.map((n) => ({
        id: n.id,
        type: flowType(n),
        position: savedPositions[n.id] ?? { x: 0, y: 0 },
        data: { node: n },
        className: savedPositions[n.id] ? undefined : 'pm-pending',
        draggable: true,
        selectable: false,
      })));
      return;
    }
    // Update: keep positions, add new nodes for placement, fade out removed ones.
    setNodes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]));
      const next: FlowNode[] = [];
      const newIds: string[] = [];
      for (const n of model.nodes) {
        const old = byId.get(n.id);
        if (old && !removing.current.has(n.id)) next.push({ ...old, type: flowType(n), data: { node: n } });
        else {
          removing.current.delete(n.id);
          newIds.push(n.id);
          next.push({ id: n.id, type: flowType(n), position: { x: 0, y: 0 }, data: { node: n }, className: 'pm-pending', draggable: true, selectable: false });
        }
      }
      const keep = new Set(model.nodes.map((n) => n.id));
      for (const old of prev) {
        if (keep.has(old.id)) continue;
        if (!removing.current.has(old.id)) {
          removing.current.add(old.id);
          setTimeout(() => {
            if (!removing.current.has(old.id)) return;
            removing.current.delete(old.id);
            setNodes((cur) => cur.filter((n) => n.id !== old.id));
          }, FADE_MS);
        }
        next.push({ ...old, className: 'pm-fading', draggable: false });
      }
      if (newIds.length > 0) pending.current = { full: false, newIds: [...(pending.current?.newIds ?? []), ...newIds], reset: false, focus: pending.current?.focus };
      return next;
    });
  }, [props.model, props.showToken]);

  // ── layout once every node is measured ───────────────────────────────────
  useEffect(() => {
    const p = pending.current;
    if (!p || layoutRunning.current) return;
    if (propsRef.current.model.nodes.length === 0) {
      pending.current = undefined;
      propsRef.current.onLayoutError(null);
      return;
    }
    if (nodes.length === 0) return; // the nodes of the new model are not rendered yet
    if (!nodes.every((n) => (n.measured?.width ?? 0) > 0)) return;
    pending.current = undefined;
    for (const n of nodes) sizes.current.set(n.id, { width: n.measured?.width ?? 0, height: n.measured?.height ?? 0 });
    const model = propsRef.current.model;
    const finish = (positions: Positions | undefined, newRoutes: Record<string, Point[]> | undefined): void => {
      if (positions) {
        setNodes((cur) => cur.map((n) => (positions[n.id] ? { ...n, position: positions[n.id], className: n.className === 'pm-pending' ? undefined : n.className } : n.className === 'pm-pending' ? { ...n, className: undefined } : n)));
      }
      if (newRoutes) setRoutes(newRoutes);
      requestAnimationFrame(() => {
        if (p.restore) {
          void rf.setViewport(p.restore);
        } else if (p.reset) {
          fit();
        }
        if (p.focus) focusOn(p.focus);
        savePositionsSoon();
      });
    };
    const needLayout = p.full || p.newIds.length > 0;
    if (!needLayout) {
      finish(undefined, undefined);
      return;
    }
    layoutRunning.current = true;
    const visibleSizes = new Map([...sizes.current].filter(([id]) => nodes.some((n) => n.id === id && !removing.current.has(id))));
    const layoutStarted = performance.now();
    runLayout(visibleSizes, model.edges)
      .then((res) => {
        propsRef.current.onLayoutError(null);
        // NFR-04: timing in the webview, visible in the "ProjectMapper" output channel.
        logToExtension('info', `layout ${model.scopeKey}: ${visibleSizes.size} nodes in ${Math.round(performance.now() - layoutStarted)} ms`);
        if (p.full) {
          layoutPos.current = { ...res.positions };
          finish(res.positions, res.routes);
          propsRef.current.onLayout?.(res.positions);
          return;
        }
        const saved: Positions = {};
        for (const n of rf.getNodes()) if (!p.newIds.includes(n.id) && !removing.current.has(n.id)) saved[n.id] = n.position;
        finish(placeNewNodes(p.newIds, saved, res.positions, sizes.current, model.edges), undefined);
      })
      .catch((err: unknown) => {
        // §7.6: nodes in a grid without edges + message.
        const message = err instanceof Error ? err.message : String(err);
        logToExtension('warn', `layout ${model.scopeKey} failed: ${message}`);
        propsRef.current.onLayoutError(message);
        const grid: Positions = {};
        const cols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
        nodes.forEach((n, i) => {
          grid[n.id] = { x: (i % cols) * 320, y: Math.floor(i / cols) * 260 };
        });
        layoutPos.current = {};
        finish(grid, {});
      })
      .finally(() => {
        layoutRunning.current = false;
      });
  }, [nodes]);

  const focusOn = useCallback((fqn: FQN) => {
    const model = propsRef.current.model;
    const node = nodeOfMember(model, fqn);
    if (!node) return;
    const n = rf.getNode(node.id);
    if (!n) return;
    const w = n.measured?.width ?? 0;
    const h = n.measured?.height ?? 0;
    let cy = n.position.y + h / 2;
    const row = document.querySelector<HTMLElement>(`[data-member="${CSS.escape(fqn)}"]`);
    if (row) {
      const nodeEl = row.closest<HTMLElement>('.react-flow__node');
      if (nodeEl) cy = n.position.y + (row.offsetTop + row.offsetHeight / 2);
    }
    const zoom = Math.max(rf.getViewport().zoom, 0.8);
    void rf.setCenter(n.position.x + w / 2, cy, { zoom: Math.min(zoom, 1.5), duration: 300 });
    propsRef.current.onFocusDone(fqn);
  }, [rf]);

  // Focus requests for an already shown model (`focus` message / search on the same scope).
  useEffect(() => {
    if (props.focus && !pending.current && props.focusToken > 0) focusOn(props.focus);
  }, [props.focusToken]);

  // ── node changes: drag, measured sizes (resize pushes overlapped nodes down) ──
  const onNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    setNodes((cur) => {
      const next = applyNodeChanges(changes, cur);
      const resized: string[] = [];
      for (const c of changes) {
        if (c.type !== 'dimensions' || !c.dimensions) continue;
        const old = sizes.current.get(c.id);
        const node = next.find((n) => n.id === c.id);
        if (!node || node.className === 'pm-pending' || pending.current) continue;
        if (old && (Math.abs(old.width - c.dimensions.width) > 1 || Math.abs(old.height - c.dimensions.height) > 1)) resized.push(c.id);
        sizes.current.set(c.id, { width: c.dimensions.width, height: c.dimensions.height });
      }
      if (resized.length === 0) return next;
      const positions: Positions = {};
      for (const n of next) if (n.className !== 'pm-pending' && !removing.current.has(n.id)) positions[n.id] = n.position;
      const moved = pushDownOverlaps(resized, positions, sizes.current);
      if (Object.keys(moved).length === 0) return next;
      savePositionsSoon();
      return next.map((n) => (moved[n.id] ? { ...n, position: moved[n.id] } : n));
    });
  }, [savePositionsSoon]);

  // ── edges ────────────────────────────────────────────────────────────────
  const selectedNodeId = useMemo(() => {
    const sel = props.actions.selected;
    if (!sel) return undefined;
    return nodeOfMember(props.model, sel)?.id;
  }, [props.actions.selected, props.model]);

  const edges = useMemo<Edge<EdgeData>[]>(() => {
    const pos = new Map(nodes.map((n) => [n.id, n.position]));
    const routeValid = (id: string): boolean => {
      const a = pos.get(id);
      const b = layoutPos.current[id];
      return !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
    };
    const present = new Set(nodes.filter((n) => n.className !== 'pm-pending').map((n) => n.id));
    return props.model.edges
      .filter((e) => present.has(e.source) && present.has(e.target) && e.source !== e.target)
      .map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        type: 'routed',
        selectable: false,
        data: {
          edge: e,
          route: routeValid(e.source) && routeValid(e.target) ? routes[e.id] : undefined,
          highlighted: selectedNodeId !== undefined && (e.source === selectedNodeId || e.target === selectedNodeId),
        },
      }));
  }, [nodes, routes, props.model.edges, selectedNodeId]);

  // ── imperative API ───────────────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    fitView: () => fit(200),
    zoomIn: () => void rf.zoomIn({ duration: 150 }),
    zoomOut: () => void rf.zoomOut({ duration: 150 }),
    getViewport: () => rf.getViewport(),
    setViewport: (v) => void rf.setViewport(v),
    setZoom: (zoom) => {
      const vp = rf.getViewport();
      const el = document.querySelector('.react-flow');
      const w = el?.clientWidth ?? 0;
      const h = el?.clientHeight ?? 0;
      const cx = (w / 2 - vp.x) / vp.zoom;
      const cy = (h / 2 - vp.y) / vp.zoom;
      void rf.setViewport({ zoom, x: w / 2 - cx * zoom, y: h / 2 - cy * zoom });
    },
    relayout: () => {
      layoutPos.current = {};
      pending.current = { full: true, newIds: nodes.map((n) => n.id), reset: true };
      setNodes((cur) => cur.map((n) => ({ ...n })));
    },
    descendTarget: () => {
      const model = propsRef.current.model;
      const sel = propsRef.current.actions.selected;
      const selected = sel ? model.nodes.find((n) => n.fqn === sel && n.navigable) : undefined;
      if (selected) return selected;
      const vp = rf.getViewport();
      const el = document.querySelector('.react-flow');
      const cx = ((el?.clientWidth ?? 0) / 2 - vp.x) / vp.zoom;
      const cy = ((el?.clientHeight ?? 0) / 2 - vp.y) / vp.zoom;
      let best: DiagramNode | undefined;
      let bestD = Infinity;
      for (const n of rf.getNodes()) {
        const dn = n.data.node;
        if (!dn.navigable || dn.fqn === undefined) continue;
        if (model.level === 'class' && dn.kind !== 'external') continue;
        const d = Math.hypot(n.position.x + (n.measured?.width ?? 0) / 2 - cx, n.position.y + (n.measured?.height ?? 0) / 2 - cy);
        if (d < bestD) {
          bestD = d;
          best = dn;
        }
      }
      return best;
    },
    lockSemanticZoom: () => {
      lockUntil.current = Date.now() + SEMANTIC_ZOOM_LOCK_MS;
    },
    geometry: () => ({
      nodes: rf.getNodes().filter((n) => !removing.current.has(n.id) && n.className !== 'pm-pending').map((n) => ({ node: n.data.node, x: n.position.x, y: n.position.y, width: n.measured?.width ?? 0, height: n.measured?.height ?? 0 })),
      routes: Object.fromEntries(edges.filter((e) => e.data?.route).map((e) => [e.id, e.data?.route ?? []])),
    }),
  }), [rf, fit, nodes, edges]);

  // ── semantic zoom (FR-B1.3) ──────────────────────────────────────────────
  const onMove = useCallback((event: MouseEvent | TouchEvent | null, vp: Viewport) => {
    propsRef.current.onViewport(vp);
    const p = propsRef.current;
    if (!p.semanticZoom || !event || Date.now() < lockUntil.current || pending.current) return;
    const isWheel = event.type === 'wheel';
    const isPinch = typeof TouchEvent !== 'undefined' && event instanceof TouchEvent && event.touches.length >= 2;
    if (!isWheel && !isPinch) return;
    if (vp.zoom >= SEMANTIC_ZOOM_IN) {
      const point = 'clientX' in event ? { x: event.clientX, y: event.clientY } : { x: event.touches[0].clientX, y: event.touches[0].clientY };
      const flow = rf.screenToFlowPosition(point);
      const hit = rf.getNodes().find((n) => n.data.node.navigable && flow.x >= n.position.x && flow.x <= n.position.x + (n.measured?.width ?? 0) && flow.y >= n.position.y && flow.y <= n.position.y + (n.measured?.height ?? 0));
      if (hit && !(p.model.level === 'class' && hit.data.node.fqn === (p.model.scope.kind === 'class' ? p.model.scope.fqn : undefined))) {
        lockUntil.current = Date.now() + SEMANTIC_ZOOM_LOCK_MS;
        void rf.setCenter(hit.position.x + (hit.measured?.width ?? 0) / 2, hit.position.y + (hit.measured?.height ?? 0) / 2, { zoom: vp.zoom, duration: 300 });
        setTimeout(() => propsRef.current.onSemanticZoom('in', hit.data.node), 300);
      }
    } else if (vp.zoom <= fitZoom.current * 0.5) {
      lockUntil.current = Date.now() + SEMANTIC_ZOOM_LOCK_MS;
      p.onSemanticZoom('out');
    }
  }, [rf]);

  return (
    <CanvasContext.Provider value={props.actions}>
      <MarkerDefs />
      <ReactFlow<FlowNode, Edge<EdgeData>>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={() => savePositionsSoon()}
        onPaneClick={() => props.actions.onPaneClick()}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          props.actions.onContextMenu(e as unknown as React.MouseEvent, { kind: 'pane' });
        }}
        onMove={onMove}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        nodesConnectable={props.editMode}
        onConnect={(c) => {
          const s = props.model.nodes.find((n) => n.id === c.source)?.fqn;
          const t2 = props.model.nodes.find((n) => n.id === c.target)?.fqn;
          if (s && t2) props.onConnect(s, t2);
        }}
        onEdgeContextMenu={(e, edge) => {
          e.preventDefault();
          const d = (edge.data)?.edge;
          if (d) props.actions.onContextMenu(e, { kind: 'edge', edge: d });
        }}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        attributionPosition="bottom-left"
        aria-label={t('Diagram')}
      >
        <MiniMap pannable zoomable className="pm-minimap" maskColor="var(--pm-minimap-mask)" nodeColor="var(--pm-minimap-node)" ariaLabel={t('Mini map')} />
      </ReactFlow>
    </CanvasContext.Provider>
  );
});

// FR-B6.5 — compare mode: two diagrams side by side (50/50) with a shared header (labels, summary,
// breadcrumbs, search), one layout of the union of both models, synchronized cameras, inspector.
import { ReactFlowProvider, type Viewport } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CompareSummary, ElementDetails, SearchHit, ToWebview } from '../../shared/protocol';
import type { DiagramModel, DiagramNode, Scope } from '../../shared/diagram-model';
import type { FQN } from '../../shared/ir';
import { Canvas, type CanvasHandle } from '../canvas/Canvas';
import type { CanvasActions } from '../canvas/context';
import type { LayoutResult } from '../canvas/placement';
import { Inspector } from '../inspector/Inspector';
import { Icon } from '../icons/Icon';
import { setStrings, t } from '../l10n';
import { onMessage, post } from '../vscode-api';
import { Breadcrumbs } from './Breadcrumbs';
import { SearchBox, type SearchBoxHandle } from './SearchBox';

interface CompareState {
  left: DiagramModel;
  right: DiagramModel;
  leftLabel: string;
  rightLabel: string;
  summary: CompareSummary;
  token: number;
}

function union(a: DiagramModel, b: DiagramModel): DiagramModel {
  const nodes = new Map<string, DiagramNode>();
  for (const n of a.nodes) nodes.set(n.id, n);
  for (const n of b.nodes) nodes.set(n.id, n);
  const edges = new Map([...a.edges, ...b.edges].map((e) => [e.id, e]));
  return { ...b, scopeKey: `union:${b.scopeKey}`, nodes: [...nodes.values()], edges: [...edges.values()] };
}

function intoScope(node: DiagramNode): Scope | undefined {
  if (node.fqn === undefined || !node.navigable) return undefined;
  if (node.kind === 'package') return { kind: 'package', fqn: node.fqn };
  if (node.kind === 'module') return { kind: 'module', fqn: node.fqn };
  if (node.kind === 'class' || node.kind === 'interface' || node.kind === 'external') return { kind: 'class', fqn: node.fqn };
  return undefined;
}

export function CompareApp(): JSX.Element {
  const [state, setState] = useState<CompareState | null>(null);
  const [layout, setLayout] = useState<(LayoutResult & { token: number }) | null>(null);
  const [selected, setSelected] = useState<FQN | null>(null);
  const [details, setDetails] = useState<ElementDetails | null>(null);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const left = useRef<CanvasHandle>(null);
  const right = useRef<CanvasHandle>(null);
  const syncing = useRef(false);
  const searchRef = useRef<SearchBoxHandle>(null);
  const seq = useRef(0);

  useEffect(() => {
    const off = onMessage((msg: ToWebview) => {
      if (msg.type === 'init') setStrings(msg.strings, msg.locale);
      else if (msg.type === 'compare/show') {
        setState((s) => ({ left: msg.left, right: msg.right, leftLabel: msg.leftLabel, rightLabel: msg.rightLabel, summary: msg.summary, token: (s?.token ?? 0) + 1 }));
        setLayout(null);
        setSelected(null);
      } else if (msg.type === 'details') setDetails(msg.details);
      else if (msg.type === 'search/results' && msg.requestId === String(seq.current)) setHits(msg.hits);
    });
    post({ type: 'ready', panel: 'compare' });
    return off;
  }, []);

  const navigate = useCallback((scope: Scope) => post({ type: 'compare/navigate', scope }), []);
  const select = useCallback((fqn: FQN | null) => {
    setSelected(fqn);
    post({ type: 'select', fqn });
  }, []);

  const actions = useMemo<CanvasActions>(() => ({
    level: state?.right.level ?? 'package',
    selected,
    highlighted: null,
    editMode: false,
    onNodeClick: (node) => {
      const m = state?.right;
      if (m?.scope.kind === 'class' && node.fqn === m.scope.fqn) return select(node.fqn);
      const into = intoScope(node);
      if (into) navigate(into);
      else if (node.fqn !== undefined) select(node.fqn);
    },
    onNodeDoubleClick: () => undefined,
    onChipClick: (node, chip) => navigate(node.kind === 'module' ? { kind: 'class', fqn: chip.id } : { kind: 'module', fqn: chip.id }),
    onSelect: select,
    onMemberDoubleClick: (fqn) => post({ type: 'openInEditor', fqn }),
    onPaneClick: () => select(null),
    onContextMenu: (e) => e.preventDefault(),
  }), [state, selected, select, navigate]);

  const unionModel = useMemo(() => (state ? union(state.left, state.right) : null), [state]);
  const sync = (from: 'left' | 'right', v: Viewport): void => {
    if (syncing.current) return;
    syncing.current = true;
    (from === 'left' ? right : left).current?.setViewport(v);
    requestAnimationFrame(() => {
      syncing.current = false;
    });
  };

  const common = {
    resetViewport: true,
    focusToken: 0,
    actions,
    semanticZoom: false,
    onPositions: () => undefined,
    onSemanticZoom: () => undefined,
    onLayoutError: () => undefined,
    onFocusDone: () => undefined,
    editMode: false,
    onConnect: () => undefined,
  };

  return (
    <div className="pm-app pm-compare">
      <header className="pm-header">
        <span className="pm-logo" aria-hidden="true" />
        <span className="pm-title">
          {state ? (
            <><span title={state.leftLabel}>{state.leftLabel}</span><Icon name="arrow-swap" /><span title={state.rightLabel}>{state.rightLabel}</span></>
          ) : t('Comparing…')}
        </span>
        {state && (
          <span className="pm-compare-summary" title={t('Added · removed · modified')}>
            <span className="pm-git-added">+{state.summary.added}</span> · <span className="pm-git-removed">−{state.summary.removed}</span> · <span className="pm-git-modified">~{state.summary.modified}</span>
          </span>
        )}
        <Breadcrumbs model={state?.right ?? null} onNavigate={navigate} />
        <span className="pm-spacer" />
        <SearchBox
          ref={searchRef}
          hits={hits}
          compact={false}
          onQuery={(q) => {
            seq.current++;
            if (q.trim() === '') setHits([]);
            else post({ type: 'search', requestId: String(seq.current), query: q });
          }}
          onPick={(hit) => navigate({ kind: 'class', fqn: hit.fqn })}
        />
      </header>
      <div className="pm-body">
        {state && unionModel && !layout && (
          <div className="pm-compare-layout" aria-hidden="true">
            <ReactFlowProvider>
              <Canvas {...common} model={unionModel} showToken={state.token} savedPositions={{}} onViewport={() => undefined} onLayout={(result) => setLayout({ ...result, token: state.token })} />
            </ReactFlowProvider>
          </div>
        )}
        <main className="pm-compare-sides">
          {state && layout && layout.token === state.token ? (
            <>
              <section className="pm-compare-side" aria-label={state.leftLabel}>
                <div className="pm-compare-label">{state.leftLabel}</div>
                <ReactFlowProvider>
                  <Canvas {...common} ref={left} model={state.left} showToken={state.token} savedPositions={layout.positions} savedRoutes={layout.routes} onViewport={(v) => sync('left', v)} />
                </ReactFlowProvider>
              </section>
              <section className="pm-compare-side" aria-label={state.rightLabel}>
                <div className="pm-compare-label">{state.rightLabel}</div>
                <ReactFlowProvider>
                  <Canvas {...common} ref={right} model={state.right} showToken={state.token} savedPositions={layout.positions} savedRoutes={layout.routes} onViewport={(v) => sync('right', v)} />
                </ReactFlowProvider>
              </section>
            </>
          ) : (
            <div className="pm-center-state"><div className="pm-spinner" aria-hidden="true" /><div>{t('Comparing…')}</div></div>
          )}
        </main>
        <aside className="pm-inspector" style={{ width: 300 }} aria-label={t('Inspector')}>
          <div className="pm-inspector-head"><span>{t('Details')}</span></div>
          <Inspector
            details={details}
            model={state?.right ?? null}
            readOnly
            actions={{
              onOpenCode: (fqn) => post({ type: 'openInEditor', fqn }),
              onSelectMember: (fqn) => select(fqn),
              onShowElement: (fqn) => navigate({ kind: 'class', fqn }),
              onSaveNote: () => undefined,
            }}
          />
        </aside>
      </div>
    </div>
  );
}

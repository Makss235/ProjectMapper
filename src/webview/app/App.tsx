// Panel webview root: protocol (§5.5), navigation and history (FR-B1.3), selection + inspector
// (FR-B2), search (FR-B1.4), states (§7.6), keyboard (§7.7).
import { ReactFlowProvider, type Viewport } from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DiagramModel, DiagramNode, Positions, Scope } from '../../shared/diagram-model';
import type { FQN } from '../../shared/ir';
import { PROTOCOL_VERSION, type ElementDetails, type SearchHit, type ToWebview, type ViewSettings } from '../../shared/protocol';
import { Canvas, MAX_ZOOM, MIN_ZOOM, type CanvasHandle } from '../canvas/Canvas';
import type { CanvasActions, MenuTarget } from '../canvas/context';
import { Inspector } from '../inspector/Inspector';
import { Icon } from '../icons/Icon';
import { setStrings, t } from '../l10n';
import { getState, onMessage, post, setState } from '../vscode-api';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { Header } from './Header';
import { Legend } from './Legend';
import { LevelSlider } from './LevelSlider';
import type { SearchBoxHandle } from './SearchBox';
import { exportMenuItems, handleExportRender } from './export-actions';
import { DraftBar, type DraftState } from './DraftBar';
import { FormDialog } from '../editing/Forms';
import { Toolbar } from '../editing/Toolbar';
import { resolveValidation, selectionInfo, useEditing } from '../editing/useEditing';

export const MAX_VISIBLE_NODES = 150;
const HISTORY_LIMIT = 50;
const HIGHLIGHT_MS = 2000;
const NARROW_PX = 700;

interface HistoryEntry {
  scope: Scope;
  scopeKey: string;
  viewport: Viewport;
  selected: FQN | null;
}

interface ShowState {
  model: DiagramModel;
  token: number;
  positions: Positions;
  reset: boolean;
  restore?: Viewport;
  focus?: FQN;
}

const DEFAULT_SETTINGS: ViewSettings = { semanticZoom: true, stubColor: 'orange', exportLightTheme: true, readOnly: false };

function intoScope(node: DiagramNode): Scope | undefined {
  if (node.fqn === undefined || !node.navigable) return undefined;
  switch (node.kind) {
    case 'package': return { kind: 'package', fqn: node.fqn };
    case 'module': return { kind: 'module', fqn: node.fqn };
    case 'class':
    case 'interface':
    case 'external': return { kind: 'class', fqn: node.fqn };
    default: return undefined;
  }
}

function scopeFqn(scope: Scope): FQN | undefined {
  return scope.kind === 'package' || scope.kind === 'module' || scope.kind === 'class' ? scope.fqn : undefined;
}

export function App({ panel }: { panel: 'main' | 'compare' }): JSX.Element {
  const [ready, setReady] = useState(false);
  const [protocolMismatch, setProtocolMismatch] = useState<number | null>(null);
  const [settings, setSettings] = useState<ViewSettings>(DEFAULT_SETTINGS);
  const [show, setShow] = useState<ShowState | null>(null);
  const [model, setModel] = useState<DiagramModel | null>(null);
  const [selected, setSelected] = useState<FQN | null>(null);
  const [highlighted, setHighlighted] = useState<FQN | null>(null);
  const [details, setDetails] = useState<ElementDetails | null>(null);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [back, setBack] = useState<HistoryEntry[]>([]);
  const [forward, setForward] = useState<HistoryEntry[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const [layoutError, setLayoutError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [focusToken, setFocusToken] = useState(0);
  const [focusFqn, setFocusFqn] = useState<FQN | undefined>(undefined);
  const [narrow, setNarrow] = useState(window.innerWidth < NARROW_PX);
  const [inspectorOpen, setInspectorOpen] = useState(window.innerWidth >= NARROW_PX);
  const [inspectorWidth, setInspectorWidth] = useState(320);
  const [draftState, setDraftState] = useState<DraftState>({ count: 0, conflicts: 0, canApply: false });
  const editing = useEditing(model, selected);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const canvas = useRef<CanvasHandle>(null);
  const searchRef = useRef<SearchBoxHandle>(null);
  const restoring = useRef<HistoryEntry | null>(null);
  const requestSeq = useRef(0);
  const lastSearch = useRef('');
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const modelRef = useRef<DiagramModel | null>(null);
  modelRef.current = model;
  const selectedRef = useRef<FQN | null>(null);
  selectedRef.current = selected;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const select = useCallback((fqn: FQN | null) => {
    setSelected(fqn);
    post({ type: 'select', fqn });
    setState({ selected: fqn });
  }, []);

  const highlight = useCallback((fqn: FQN) => {
    setHighlighted(fqn);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
  }, []);

  const snapshot = useCallback((): HistoryEntry | null => {
    const m = modelRef.current;
    if (!m) return null;
    return { scope: m.scope, scopeKey: m.scopeKey, viewport: canvas.current?.getViewport() ?? { x: 0, y: 0, zoom: 1 }, selected: selectedRef.current };
  }, []);

  const navigate = useCallback((scope: Scope, focus?: FQN) => {
    post(focus !== undefined ? { type: 'navigate', scope, focus } : { type: 'navigate', scope });
  }, []);

  // ── messages from the extension ──────────────────────────────────────────
  useEffect(() => {
    const off = onMessage((msg: ToWebview) => {
      switch (msg.type) {
        case 'init':
          setStrings(msg.strings, msg.locale);
          setSettings(msg.settings);
          setProtocolMismatch(msg.protocol !== PROTOCOL_VERSION ? msg.protocol : null);
          setReady(true);
          break;
        case 'settings/changed':
          setSettings(msg.settings);
          break;
        case 'diagram/show': {
          const prev = modelRef.current;
          let restore: Viewport | undefined;
          let sel: FQN | null = msg.focus ?? null;
          const r = restoring.current;
          if (r && r.scopeKey === msg.model.scopeKey) {
            restore = r.viewport;
            sel = msg.focus ?? r.selected;
            restoring.current = null;
          } else if (prev && prev.scopeKey !== msg.model.scopeKey) {
            const snap = snapshot();
            if (snap) setBack((b) => [...b, snap].slice(-HISTORY_LIMIT));
            setForward([]);
          } else if (prev && prev.scopeKey === msg.model.scopeKey && !msg.resetViewport) {
            restore = canvas.current?.getViewport();
          }
          if (!restore) {
            const st = getState();
            if (!prev && st.scopeKey === msg.model.scopeKey && st.viewport) restore = st.viewport;
          }
          canvas.current?.lockSemanticZoom();
          setShowAll(false);
          setLayoutError(null);
          setModel(msg.model);
          if (!msg.model.editable) editingRef.current.setEditMode(false);
          setShow((s) => ({ model: msg.model, token: (s?.token ?? 0) + 1, positions: msg.positions, reset: msg.resetViewport, restore, focus: msg.focus }));
          setSelected(sel);
          post({ type: 'select', fqn: sel });
          if (msg.focus) highlight(msg.focus);
          setState({ scopeKey: msg.model.scopeKey, selected: sel });
          break;
        }
        case 'diagram/update': {
          setModel(msg.model);
          const sel = selectedRef.current;
          if (sel && !msg.model.nodes.some((n) => n.fqn === sel || n.id === sel || n.members?.some((m) => m.id === sel) || n.chips?.some((c) => c.id === sel))) select(null);
          break;
        }
        case 'details':
          setDetails(msg.details);
          break;
        case 'search/results':
          if (msg.requestId === String(requestSeq.current)) setHits(msg.hits);
          break;
        case 'focus':
          setFocusFqn(msg.fqn);
          setFocusToken((x) => x + 1);
          setSelected(msg.fqn);
          post({ type: 'select', fqn: msg.fqn });
          highlight(msg.fqn);
          break;
        case 'draft/state':
          setDraftState({ count: msg.count, conflicts: msg.conflicts, canApply: msg.canApply });
          break;
        case 'draft/validation':
          resolveValidation(msg.requestId, msg.result);
          break;
        case 'export/render':
          void handleExportRender(msg, () => canvas.current?.geometry(), () => modelRef.current, settingsRef.current);
          break;
        default:
          break;
      }
    });
    post({ type: 'ready', panel });
    return off;
  }, [panel, snapshot, highlight, select]);

  // ── history ──────────────────────────────────────────────────────────────
  const goBack = useCallback(() => {
    if (back.length === 0) return;
    const target = back[back.length - 1];
    const snap = snapshot();
    setBack(back.slice(0, -1));
    if (snap) setForward((f) => [...f, snap]);
    restoring.current = target;
    navigate(target.scope);
  }, [back, snapshot, navigate]);

  const goForward = useCallback(() => {
    if (forward.length === 0) return;
    const target = forward[forward.length - 1];
    const snap = snapshot();
    setForward(forward.slice(0, -1));
    if (snap) setBack((b) => [...b, snap]);
    restoring.current = target;
    navigate(target.scope);
  }, [forward, snapshot, navigate]);

  // ── level navigation ─────────────────────────────────────────────────────
  const parentCrumb = useMemo(() => {
    const crumbs = model?.breadcrumbs ?? [];
    return model && model.level !== 'custom' && model.level !== 'selection' && crumbs.length > 1 ? crumbs[crumbs.length - 2].scope : undefined;
  }, [model]);

  const levelUp = useCallback(() => {
    const m = modelRef.current;
    if (!m || !parentCrumb) return;
    navigate(parentCrumb, scopeFqn(m.scope));
  }, [parentCrumb, navigate]);

  const levelDown = useCallback(() => {
    const target = canvas.current?.descendTarget();
    const scope = target ? intoScope(target) : undefined;
    if (scope) navigate(scope);
  }, [navigate]);

  // ── canvas interactions (FR-B1.3, view mode) ─────────────────────────────
  const openMenu = useCallback((e: React.MouseEvent, target: MenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    const m = modelRef.current;
    const items: MenuItem[] = [];
    if (target.kind === 'node') {
      const n = target.node;
      const into = intoScope(n);
      if (n.kind === 'missing') {
        if (m?.scope.kind === 'custom' && n.fqn) {
          const diagramId = m.scope.diagramId;
          const fqn = n.fqn;
          items.push({ label: t('Remove from diagram'), onClick: () => post({ type: 'diagram/removeElement', diagramId, fqn }) });
        }
      } else {
        if (into) items.push({ label: n.kind === 'package' || n.kind === 'module' ? t('Open') : t('Open class level'), onClick: () => navigate(into) });
        if (n.fqn !== undefined) {
          const fqn = n.fqn;
          items.push({ label: t('Go to code'), onClick: () => post({ type: 'openInEditor', fqn }) });
          if (n.kind === 'class' || n.kind === 'interface') items.push({ label: t('Add to diagram…'), onClick: () => post({ type: 'diagram/addElements', diagramId: '', fqns: [fqn] }) });
          if (m?.scope.kind === 'custom' && n.kind !== 'external') {
            const diagramId = m.scope.diagramId;
            items.push({ label: t('Remove from diagram'), onClick: () => post({ type: 'diagram/removeElement', diagramId, fqn }) });
          }
          if (m?.editable && (n.kind === 'class' || n.kind === 'interface')) {
            const ed = editingRef.current;
            items.push(
              { label: t('Add method'), onClick: () => ed.addMethod(fqn) },
              { label: t('Add field'), onClick: () => ed.addField(fqn) },
              { label: t('Rename'), onClick: () => ed.rename(fqn) },
              { label: t('Delete'), onClick: () => ed.remove(fqn) },
            );
          }
        }
      }
    } else if (target.kind === 'member') {
      const fqn = target.fqn;
      items.push({ label: t('Go to code'), onClick: () => post({ type: 'openInEditor', fqn }) });
      if (m?.editable) {
        const ed = editingRef.current;
        items.push(
          { label: t('Edit…'), onClick: () => ed.editMember(fqn) },
          { label: t('Rename'), onClick: () => ed.rename(fqn) },
          { label: t('Delete'), onClick: () => ed.remove(fqn) },
        );
      }
    } else if (target.kind === 'edge') {
      const e = target.edge;
      if (m?.editable && (e.kind === 'inheritance' || e.kind === 'realization') && !e.target.startsWith('ext:')) {
        items.push({ label: t('Delete relation'), onClick: () => editingRef.current.removeBase(e.source, e.target) });
      }
    } else {
      if (m?.editable) items.push({ label: t('Add class'), onClick: () => editingRef.current.addClass() });
      if (m?.level === 'selection') {
        items.push({ label: t('Save as diagram…'), onClick: () => editingRef.current.openForm({
          kind: 'name', title: t('Save as diagram'), initial: '',
          submit: (title) => {
            if (title.trim() === '') return Promise.resolve({ errors: [t('The title must not be empty')], warnings: [] });
            post({ type: 'diagram/create', title: title.trim() });
            return Promise.resolve({ errors: [], warnings: [] });
          },
        }) });
      }
      items.push({ label: t('Rebuild layout'), onClick: () => relayout() });
      items.push({ label: t('Fit to view'), onClick: () => canvas.current?.fitView() });
    }
    setMenu({ x: e.clientX, y: e.clientY, items });
  }, [navigate]);

  const relayout = useCallback(() => {
    const m = modelRef.current;
    if (!m) return;
    post({ type: 'positions/reset', scopeKey: m.scopeKey });
    canvas.current?.relayout();
  }, []);

  const actions = useMemo<CanvasActions>(() => ({
    level: model?.level ?? 'package',
    selected,
    highlighted,
    onNodeClick: (node) => {
      const m = modelRef.current;
      if (!m) return;
      const ed = editingRef.current;
      if (ed.editMode) {
        if (node.fqn !== undefined && ed.inheritClick(node.fqn)) return;
        if (node.fqn !== undefined) select(node.fqn);
        return;
      }
      if (node.kind === 'missing' || node.kind === 'module-functions') {
        if (node.fqn !== undefined) select(node.kind === 'missing' ? node.fqn : node.fqn);
        return;
      }
      if (m.level === 'class' && m.scope.kind === 'class' && node.fqn === m.scope.fqn) {
        select(node.fqn);
        return;
      }
      const into = intoScope(node);
      if (into) navigate(into);
      else if (node.fqn !== undefined) select(node.fqn);
    },
    onNodeDoubleClick: (node) => {
      if (!editingRef.current.editMode) return;
      const into = intoScope(node);
      if (into) navigate(into);
    },
    onChipClick: (node, chip) => {
      if (editingRef.current.editMode) {
        select(chip.id);
        return;
      }
      // Module cards contain classes, package cards contain modules / subpackages.
      navigate(node.kind === 'module' ? { kind: 'class', fqn: chip.id } : { kind: 'module', fqn: chip.id });
    },
    onMemberClick: (fqn) => select(fqn),
    onMemberDoubleClick: (fqn) => {
      if (editingRef.current.editMode) editingRef.current.editMember(fqn);
      else post({ type: 'openInEditor', fqn });
    },
    onPaneClick: () => {
      if (editingRef.current.tool === 'class') {
        editingRef.current.addClass();
        return;
      }
      select(null);
    },
    editMode: editing.editMode,
    onContextMenu: openMenu,
  }), [model?.level, selected, highlighted, select, navigate, openMenu, editing.editMode]);

  // ── keyboard (§7.7) and mouse back / forward buttons ─────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); goBack(); return; }
      if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); goForward(); return; }
      if (typing) return;
      const ed = editingRef.current;
      const editable = modelRef.current?.editable ?? false;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); post({ type: 'draft/undo' }); return; }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); post({ type: 'draft/redo' }); return; }
      if (editable && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const sel = selectedRef.current;
        const k = e.key.toLowerCase();
        if (k === 'c') { e.preventDefault(); ed.setTool('class'); return; }
        if (k === 'm') { e.preventDefault(); ed.addMethod(); return; }
        if (k === 'f') { e.preventDefault(); ed.addField(); return; }
        if (k === 'i') { e.preventDefault(); ed.setTool('inherit'); return; }
        if (e.key === 'Delete' && sel) { e.preventDefault(); ed.remove(sel); return; }
        if (e.key === 'F2' && sel) { e.preventDefault(); ed.rename(sel); return; }
      }
      if (e.key === 'Escape') {
        if (ed.tool) ed.setTool(null);
        else if (ed.editMode) ed.setEditMode(false);
        else select(null);
        setMenu(null);
      }
      else if (e.key === 'Enter') {
        const m = modelRef.current;
        const node = m?.nodes.find((n) => n.fqn === selectedRef.current && n.navigable);
        const into = node ? intoScope(node) : undefined;
        if (into) navigate(into);
      } else if (e.key === 'Backspace') { e.preventDefault(); levelUp(); }
      else if (e.key === '0') canvas.current?.fitView();
      else if (e.key === '+' || e.key === '=') canvas.current?.zoomIn();
      else if (e.key === '-') canvas.current?.zoomOut();
    };
    const onMouse = (e: MouseEvent): void => {
      if (e.button === 3) { e.preventDefault(); goBack(); }
      if (e.button === 4) { e.preventDefault(); goForward(); }
    };
    const onResize = (): void => {
      const isNarrow = window.innerWidth < NARROW_PX;
      setNarrow((was) => {
        if (isNarrow && !was) setInspectorOpen(false);
        return isNarrow;
      });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
      window.removeEventListener('resize', onResize);
    };
  }, [goBack, goForward, select, navigate, levelUp]);

  // ── search ───────────────────────────────────────────────────────────────
  const onQuery = useCallback((q: string) => {
    if (q === lastSearch.current) return;
    lastSearch.current = q;
    requestSeq.current++;
    if (q.trim() === '') {
      setHits([]);
      return;
    }
    post({ type: 'search', requestId: String(requestSeq.current), query: q });
  }, []);

  const onPick = useCallback((hit: SearchHit) => {
    // The extension maps the focus element to the level where it is visible (FR-B1.4).
    navigate({ kind: 'class', fqn: hit.fqn }, hit.fqn);
  }, [navigate]);

  // ── view model (NFR-06: at most 150 nodes unless "Show all") ─────────────
  const viewModel = useMemo(() => {
    if (!model || showAll || model.nodes.length <= MAX_VISIBLE_NODES) return model;
    const nodes = model.nodes.slice(0, MAX_VISIBLE_NODES);
    const ids = new Set(nodes.map((n) => n.id));
    return { ...model, nodes, edges: model.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
  }, [model, showAll]);

  const onViewport = useCallback((v: Viewport) => {
    setViewport(v);
    setState({ viewport: v });
  }, []);

  const exportItems = useMemo(() => (model ? exportMenuItems(model, () => canvas.current?.geometry(), settings) : []), [model, settings]);

  const empty = model && model.nodes.length === 0;
  const isRootEmpty = empty && model.level === 'package' && model.scope.kind === 'package' && model.scope.fqn === '';
  const isCustomEmpty = empty && (model.level === 'custom' || model.level === 'selection');

  return (
    <div className={`pm-app pm-stub-${settings.stubColor}${editing.editMode ? ' pm-editing' : ''}${editing.tool ? ` pm-tool-${editing.tool}` : ''}`}>
      <Header
        model={model}
        narrow={narrow}
        canBack={back.length > 0}
        canForward={forward.length > 0}
        hits={hits}
        searchRef={searchRef}
        onNavigate={(s) => navigate(s)}
        onHome={() => { const s = model?.breadcrumbs[0]?.scope; if (s) navigate(s); }}
        onBack={goBack}
        onForward={goForward}
        onRelayout={relayout}
        onQuery={onQuery}
        onPick={onPick}
        onAddHit={model?.scope.kind === 'custom' ? (hit) => { const sc = model.scope; if (sc.kind === 'custom') post({ type: 'diagram/addElements', diagramId: sc.diagramId, fqns: [hit.fqn] }); } : undefined}
        exportItems={exportItems}
      />
      {protocolMismatch !== null && <div className="pm-banner pm-warning" role="alert">{t('Protocol version mismatch: {0} ≠ {1}', protocolMismatch, PROTOCOL_VERSION)}</div>}
      {model && viewModel && viewModel.nodes.length < model.nodes.length && (
        <div className="pm-banner" role="status">
          {t('Showing {0} of {1}', viewModel.nodes.length, model.nodes.length)}
          <button type="button" className="pm-button" onClick={() => setShowAll(true)} aria-label={t('Show all')} title={t('Show all')}>{t('Show all')}</button>
        </div>
      )}
      <DraftBar state={draftState} />
      {editing.message && (
        <div className={`pm-banner${editing.message.error ? ' pm-warning' : ''}`} role={editing.message.error ? 'alert' : 'status'}>
          {editing.message.text}
          <button type="button" className="pm-icon-btn" onClick={editing.clearMessage} aria-label={t('Close')} title={t('Close')}><Icon name="close" /></button>
        </div>
      )}
      {layoutError !== null && (
        <div className="pm-banner pm-warning" role="alert">
          {t('Could not build the layout')}
          <button type="button" className="pm-button" onClick={() => canvas.current?.relayout()} aria-label={t('Retry')} title={t('Retry')}>{t('Retry')}</button>
        </div>
      )}
      <div className="pm-body">
        <main className="pm-canvas" onContextMenu={(e) => e.preventDefault()}>
          {!ready || !show || !viewModel ? (
            <div className="pm-center-state"><div className="pm-spinner" aria-hidden="true" /><div>{t('Analyzing the project…')}</div></div>
          ) : (
            <ReactFlowProvider>
              <Canvas
                ref={canvas}
                model={viewModel}
                showToken={show.token}
                savedPositions={show.positions}
                resetViewport={show.reset}
                restoreViewport={show.restore}
                focus={focusFqn ?? show.focus}
                focusToken={focusToken}
                actions={actions}
                semanticZoom={settings.semanticZoom}
                onPositions={(positions) => post({ type: 'positions/save', scopeKey: viewModel.scopeKey, positions })}
                onViewport={onViewport}
                onSemanticZoom={(dir, node) => {
                  if (dir === 'out') levelUp();
                  else if (node) {
                    const s = intoScope(node);
                    if (s) navigate(s);
                  }
                }}
                onLayoutError={setLayoutError}
                editMode={editing.editMode}
                onConnect={(source, target) => editing.connect(source, target)}
                onFocusDone={() => setFocusFqn(undefined)}
              />
              {isRootEmpty && (
                <div className="pm-center-state pm-overlay">
                  <div>{t('No Python files found. Check the projectMapper.sourceRoots and projectMapper.exclude settings.')}</div>
                  <a className="pm-button" href="command:workbench.action.openSettings?%5B%22projectMapper%22%5D">{t('Open Settings')}</a>
                </div>
              )}
              {isCustomEmpty && (
                <div className="pm-center-state pm-overlay"><div>{t('Add classes: search → “Add to diagram”, or create new ones with the “Class” tool.')}</div></div>
              )}
              <Toolbar
                editable={!!model?.editable}
                editMode={editing.editMode}
                tool={editing.tool}
                canUndo={draftState.count > 0}
                canRedo
                hasSelection={!!selectionInfo(model, selected)}
                onToggleEdit={() => editing.setEditMode(!editing.editMode)}
                onClassTool={() => editing.setTool('class')}
                onMethod={() => editing.addMethod()}
                onField={() => editing.addField()}
                onInheritTool={() => editing.setTool('inherit')}
                onDelete={() => { if (selected) editing.remove(selected); }}
                onUndo={() => post({ type: 'draft/undo' })}
                onRedo={() => post({ type: 'draft/redo' })}
              />
              <Legend />
              <div className="pm-slider-wrap">
                <LevelSlider
                  level={model?.level ?? 'package'}
                  zoom={viewport.zoom}
                  minZoom={MIN_ZOOM}
                  maxZoom={MAX_ZOOM}
                  canAscend={!!parentCrumb}
                  canDescend={!!model && model.nodes.some((n) => n.navigable && (model.level !== 'class' || n.kind === 'external'))}
                  onZoom={(z) => canvas.current?.setZoom(z)}
                  onLevel={(dir) => (dir === 'up' ? levelUp() : levelDown())}
                  onZoomIn={() => canvas.current?.zoomIn()}
                  onZoomOut={() => canvas.current?.zoomOut()}
                  onFit={() => canvas.current?.fitView()}
                />
              </div>
            </ReactFlowProvider>
          )}
        </main>
        {inspectorOpen ? (
          <aside className="pm-inspector" style={{ width: inspectorWidth }} aria-label={t('Inspector')}>
            <div
              className="pm-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label={t('Resize the inspector')}
              onPointerDown={(e) => {
                const startX = e.clientX;
                const startW = inspectorWidth;
                const move = (ev: PointerEvent): void => setInspectorWidth(Math.min(560, Math.max(240, startW + (startX - ev.clientX))));
                const up = (): void => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up);
              }}
            />
            <div className="pm-inspector-head">
              <h2>{t('Details')}</h2>
              <button type="button" className="pm-icon-btn" onClick={() => setInspectorOpen(false)} aria-label={t('Collapse the inspector')} title={t('Collapse the inspector')}><Icon name="layout-sidebar-right-off" /></button>
            </div>
            <Inspector
              details={details}
              model={model}
              actions={{
                onOpenCode: (fqn) => post({ type: 'openInEditor', fqn }),
                onSelectMember: (fqn) => {
                  const m = modelRef.current;
                  const onCanvas = m?.nodes.some((n) => n.fqn === fqn || n.members?.some((r) => r.id === fqn) || n.chips?.some((c) => c.id === fqn));
                  if (onCanvas) { select(fqn); highlight(fqn); setFocusFqn(fqn); setFocusToken((x) => x + 1); }
                  else navigate({ kind: 'class', fqn }, fqn);
                },
                onShowElement: (fqn) => navigate({ kind: 'class', fqn }, fqn),
                onSaveNote: (fqn, text) => post({ type: 'note/save', fqn, text }),
              }}
            />
          </aside>
        ) : (
          <button type="button" className="pm-icon-btn pm-inspector-collapsed" onClick={() => setInspectorOpen(true)} aria-label={t('Show the inspector')} title={t('Show the inspector')}><Icon name="layout-sidebar-right" /></button>
        )}
      </div>
      {editing.form && <FormDialog spec={editing.form} onClose={editing.closeForm} />}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

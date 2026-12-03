// FR-D1.2 — standalone SVG of the whole current diagram, generated from the rendered canvas:
// node boxes from their flow positions, texts / dots / separators from their measured boxes,
// edges from the rendered paths. Only rect, text, path, line, circle, defs/marker, style; no
// foreignObject, no external resources. Long texts are cut with an ellipsis by measured width.
import type { DiagramEdge, DiagramNode } from '../../shared/diagram-model';
import { ARROW, isTriangle, RELATION_KINDS, TRIANGLE } from '../canvas/edges/edge-style';

export const SVG_FONT = '"Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif';
const PADDING = 20;

export interface Palette {
  background: string;
  text: string;
  muted: string;
  border: string;
  cardBackground: string;
  chipBackground: string;
  edges: Record<DiagramEdge['kind'], string>;
  implemented: string;
  partial: string;
  stub: string;
  abstract: string;
  link: string;
}

export function lightPalette(stubColor: 'orange' | 'red'): Palette {
  return {
    background: '#ffffff', text: '#1f2328', muted: '#59636e', border: '#d0d7de', cardBackground: '#f6f8fa', chipBackground: '#eaeef2',
    edges: { inheritance: '#1768b5', realization: '#7856a1', dependency: '#7856a1', association: '#475569', import: '#637383' },
    implemented: '#1a7f37', partial: '#9a6700', stub: stubColor === 'red' ? '#cf222e' : '#bc4c00', abstract: '#59636e', link: '#0969da',
  };
}

/** Palette of the current VS Code theme (export.lightTheme = false). */
export function themePalette(stubColor: 'orange' | 'red'): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string): string => css.getPropertyValue(name).trim() || fallback;
  return {
    background: v('--vscode-editor-background', '#1e1e1e'), text: v('--vscode-editorWidget-foreground', v('--vscode-foreground', '#cccccc')),
    muted: v('--vscode-descriptionForeground', '#9d9d9d'), border: v('--vscode-panel-border', '#3c3c3c'), cardBackground: v('--vscode-editorWidget-background', '#252526'),
    chipBackground: v('--vscode-badge-background', '#4d4d4d'), implemented: v('--vscode-charts-green', '#89d185'),
    edges: {
      inheritance: v('--vscode-charts-blue', v('--vscode-textLink-foreground', '#3794ff')),
      realization: v('--vscode-charts-purple', v('--vscode-symbolIcon-methodForeground', '#9767b7')),
      dependency: v('--vscode-charts-purple', v('--vscode-symbolIcon-methodForeground', '#9767b7')),
      association: v('--vscode-editorWidget-foreground', '#cccccc'), import: v('--vscode-descriptionForeground', '#9d9d9d'),
    },
    partial: v('--vscode-charts-yellow', '#cca700'), stub: v(stubColor === 'red' ? '--vscode-charts-red' : '--vscode-charts-orange', '#d18616'),
    abstract: v('--vscode-descriptionForeground', '#9d9d9d'), link: v('--vscode-textLink-foreground', '#3794ff'),
  };
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/** Cuts `text` with "…" so that it fits `maxWidth` px in `font`. */
export function fitText(text: string, font: string, maxWidth: number): string {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx;
  if (!ctx || maxWidth <= 0) return text;
  ctx.font = font;
  if (ctx.measureText(text).width <= maxWidth + 0.5) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo)}…`;
}

interface Box { x: number; y: number; width: number; height: number }

export interface ExportNode {
  node: DiagramNode;
  x: number;
  y: number;
  width: number;
  height: number;
}

function statusColor(cls: string, p: Palette): string | undefined {
  if (cls.includes('pm-dot-implemented')) return p.implemented;
  if (cls.includes('pm-dot-partial')) return p.partial;
  if (cls.includes('pm-dot-stub')) return p.stub;
  return undefined;
}

/** Text color by role: muted for secondary texts, normal otherwise. */
function textColor(el: Element, p: Palette): string {
  if (el.closest('.pm-stereotype, .pm-card-subtitle, .pm-count, .pm-extends, .pm-external-module, .pm-vis, .pm-external')) return p.muted;
  if (el.closest('.pm-more')) return p.link;
  return p.text;
}

const TEXT_SELECTOR = [
  '.pm-card-title', '.pm-card-subtitle', '.pm-chip-label', '.pm-chip-more', '.pm-stereotype', '.pm-class-name', '.pm-count', '.pm-extends',
  '.pm-vis', '.pm-row-text', '.pm-more', '.pm-external-name > span', '.pm-external-module', '.pm-missing-name', '.pm-missing-note',
].join(',');

/**
 * Builds the SVG. `nodeElement(id)` returns the rendered node element; `zoom` is the current
 * canvas zoom (DOM boxes are divided by it to get diagram units).
 */
export function buildSvg(nodes: readonly ExportNode[], edgeElements: readonly SVGGElement[], nodeElement: (id: string) => HTMLElement | null, zoom: number, p: Palette): string {
  const parts: string[] = [];
  const bounds = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
  const grow = (b: Box): void => {
    bounds.x1 = Math.min(bounds.x1, b.x);
    bounds.y1 = Math.min(bounds.y1, b.y);
    bounds.x2 = Math.max(bounds.x2, b.x + b.width);
    bounds.y2 = Math.max(bounds.y2, b.y + b.height);
  };

  // Edges first (under the nodes).
  for (const g of edgeElements) {
    const path = g.querySelector('path.react-flow__edge-path');
    const d = path?.getAttribute('d');
    if (!path || !d) continue;
    const kind = RELATION_KINDS.find((k) => path.classList.contains(`pm-edge-${k}`)) ?? 'association';
    const width = Number(path.parentElement?.getAttribute('data-edge-width')) || 1;
    parts.push(`<path d="${escapeXml(d)}" fill="none" stroke="${p.edges[kind]}" stroke-width="${width}" stroke-linejoin="round" marker-end="url(#pm-${kind})"/>`);
    try {
      const bb = (path as SVGPathElement).getBBox();
      grow({ x: bb.x, y: bb.y, width: bb.width, height: bb.height });
    } catch {
      // getBBox is unavailable for detached elements
    }
    for (const text of g.querySelectorAll<SVGTextElement>('text.pm-edge-caption')) {
      const x = Number(text.getAttribute('x'));
      const y = Number(text.getAttribute('y'));
      const vertical = text.hasAttribute('transform');
      try {
        const bounds = text.getBBox();
        const width = vertical ? bounds.height : bounds.width;
        const height = vertical ? bounds.width : bounds.height;
        grow({ x: x - width / 2, y: y - height / 2, width, height });
      } catch {
        // The route still contributes its bounds when detached SVG text cannot be measured.
      }
      const transform = vertical ? ` transform="rotate(-90 ${x} ${y})"` : '';
      parts.push(`<text x="${x}" y="${y}"${transform} text-anchor="middle" font-size="11" style="font-family:Consolas,Menlo,monospace;dominant-baseline:central" fill="${p.text}" paint-order="stroke" stroke="${p.background}" stroke-width="2.5" stroke-linejoin="round">${escapeXml(text.textContent ?? '')}</text>`);
    }
  }

  for (const n of nodes) {
    const el = nodeElement(n.node.id);
    grow(n);
    const kind = n.node.kind;
    const dashed = kind === 'external' || kind === 'missing';
    const radius = kind === 'package' || kind === 'module' ? 8 : 4;
    const fill = dashed ? 'none' : p.cardBackground;
    parts.push(`<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="${radius}" fill="${fill}" stroke="${p.border}"${dashed ? ' stroke-dasharray="4 3"' : ''}/>`);
    if (!el) {
      parts.push(`<text x="${n.x + 8}" y="${n.y + 18}" font-size="13" font-weight="700" fill="${p.text}">${escapeXml(fitText(n.node.label, `700 13px ${SVG_FONT}`, n.width - 16))}</text>`);
      continue;
    }
    const origin = el.getBoundingClientRect();
    const rel = (e: Element): Box => {
      const r = e.getBoundingClientRect();
      return { x: n.x + (r.left - origin.left) / zoom, y: n.y + (r.top - origin.top) / zoom, width: r.width / zoom, height: r.height / zoom };
    };
    // Section separators and header line.
    for (const sep of el.querySelectorAll('.pm-class-header, .pm-section + .pm-section, .pm-more')) {
      const b = rel(sep);
      const y = sep.classList.contains('pm-class-header') ? b.y + b.height : b.y;
      parts.push(`<line x1="${n.x}" y1="${y}" x2="${n.x + n.width}" y2="${y}" stroke="${p.border}"/>`);
    }
    // Chips (rounded backgrounds), progress bars.
    for (const chip of el.querySelectorAll('.pm-chip:not(.pm-chip-more)')) {
      const b = rel(chip);
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="${b.height / 2}" fill="${p.chipBackground}"/>`);
    }
    for (const bar of el.querySelectorAll('.pm-progress')) {
      const b = rel(bar);
      const fillEl = bar.querySelector('.pm-progress-fill');
      const fb = fillEl ? rel(fillEl) : undefined;
      parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="${p.border}"/>`);
      if (fb && fb.width > 0) parts.push(`<rect x="${fb.x}" y="${fb.y}" width="${fb.width}" height="${fb.height}" fill="${p.implemented}"/>`);
    }
    // Status dots.
    for (const dot of el.querySelectorAll('.pm-dot')) {
      const cls = dot.getAttribute('class') ?? '';
      if (cls.includes('pm-dot-none')) continue;
      const b = rel(dot);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const color = statusColor(cls, p);
      parts.push(color ? `<circle cx="${cx}" cy="${cy}" r="4" fill="${color}"/>` : `<circle cx="${cx}" cy="${cy}" r="3.25" fill="none" stroke="${p.abstract}" stroke-width="1.5"/>`);
    }
    // Keep the node glyphs alongside the measured text in standalone SVG and PNG exports.
    for (const icon of el.querySelectorAll('svg.pm-icon')) {
      const b = rel(icon);
      let color = p.text;
      if (icon.classList.contains('pm-git')) color = statusGit(icon, p);
      else if (icon.matches('.pm-warn, .pm-draft-conflict')) color = p.stub;
      else if (icon.classList.contains('pm-note-mark')) color = p.link;
      const transform = `translate(${b.x} ${b.y}) scale(${b.width / 16} ${b.height / 16})`;
      for (const path of icon.querySelectorAll('path')) {
        const d = path.getAttribute('d');
        if (!d) continue;
        const fillRule = path.getAttribute('fill-rule') === 'evenodd' ? ' fill-rule="evenodd"' : '';
        parts.push(`<path d="${escapeXml(d)}" transform="${transform}" fill="${color}"${fillRule}/>`);
      }
    }

    // Texts.
    for (const t of el.querySelectorAll(TEXT_SELECTOR)) {
      const text = t.textContent ?? '';
      if (text.trim() === '') continue;
      const b = rel(t);
      const cs = getComputedStyle(t);
      const size = parseFloat(cs.fontSize) || 12;
      const weight = cs.fontWeight;
      const italic = cs.fontStyle === 'italic';
      const mono = t.classList.contains('pm-row-text') || t.classList.contains('pm-vis');
      const family = mono ? 'Consolas, Menlo, monospace' : SVG_FONT;
      const font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
      const container = t.closest('.pm-row, .pm-chip, .pm-class-title-row, .pm-card-header, .pm-external-name');
      // The canvas font may be narrower than the export font: allow the element's own width + 15 %.
      const available = container ? rel(container).x + rel(container).width - b.x - 4 : n.x + n.width - b.x - 6;
      const maxWidth = Math.max(available, b.width * 1.15 + 2);
      const centered = t.classList.contains('pm-stereotype') || t.classList.contains('pm-more');
      const shown = fitText(text, font, centered ? n.width - 12 : maxWidth);
      const x = centered ? n.x + n.width / 2 : b.x;
      const y = b.y + b.height / 2 + size * 0.35;
      const underline = t.closest('.pm-static') && t.classList.contains('pm-row-text');
      const color = t.classList.contains('pm-missing-note') ? p.stub : textColor(t, p);
      parts.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" font-weight="${weight}"${italic ? ' font-style="italic"' : ''}${mono ? ' font-family="Consolas, Menlo, monospace"' : ''}${centered ? ' text-anchor="middle"' : ''}${underline ? ' text-decoration="underline"' : ''}${t.classList.contains('pm-missing-name') ? ' text-decoration="line-through"' : ''} fill="${color}">${escapeXml(shown)}</text>`);
    }
  }

  if (!Number.isFinite(bounds.x1)) {
    bounds.x1 = 0;
    bounds.y1 = 0;
    bounds.x2 = 100;
    bounds.y2 = 100;
  }
  const vx = Math.floor(bounds.x1 - PADDING);
  const vy = Math.floor(bounds.y1 - PADDING);
  const vw = Math.ceil(bounds.x2 - bounds.x1 + 2 * PADDING);
  const vh = Math.ceil(bounds.y2 - bounds.y1 + 2 * PADDING);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">`,
    `<style>text{font-family:${SVG_FONT};dominant-baseline:auto}</style>`,
    '<defs>',
    ...RELATION_KINDS.map((kind) =>
      `<marker id="pm-${kind}" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="${isTriangle(kind) ? TRIANGLE : ARROW}" fill="${isTriangle(kind) ? p.background : 'none'}" stroke="${p.edges[kind]}" stroke-width="1.3"/></marker>`),
    '</defs>',
    `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${p.background}"/>`,
    ...parts,
    '</svg>',
  ].join('\n');
}

function statusGit(el: Element, p: Palette): string {
  const cls = el.getAttribute('class') ?? '';
  if (cls.includes('pm-git-added')) return p.implemented;
  if (cls.includes('pm-git-removed')) return p.stub;
  return p.partial;
}

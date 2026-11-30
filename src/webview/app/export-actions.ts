// Export menu (§7.2) and `export/render` (FR-D1): Mermaid is produced by the extension; SVG / PNG
// are produced here from the rendered canvas and sent back with `export/file`.
import type { DiagramModel } from '../../shared/diagram-model';
import type { ToWebview, ViewSettings } from '../../shared/protocol';
import type { Geometry } from '../canvas/Canvas';
import { svgToPngBase64, textToBase64 } from '../export/png';
import { buildSvg, lightPalette, themePalette } from '../export/svg';
import { t } from '../l10n';
import { logToExtension, post } from '../vscode-api';
import type { MenuItem } from './ContextMenu';

let menuRequest = 0;

function currentZoom(): number {
  const transform = document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform ?? '';
  const m = /scale\(([\d.]+)\)/.exec(transform);
  return m ? Number(m[1]) : 1;
}

/** Renders the whole current diagram as SVG text. */
export function renderSvg(geometry: Geometry, lightTheme: boolean, stubColor: 'orange' | 'red'): string {
  const palette = lightTheme ? lightPalette(stubColor) : themePalette(stubColor);
  const edges = [...document.querySelectorAll<SVGGElement>('.react-flow__edge')];
  const nodeElement = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
  return buildSvg(geometry.nodes, edges, nodeElement, currentZoom(), palette);
}

export async function renderExport(format: 'svg' | 'png', geometry: Geometry, lightTheme: boolean, stubColor: 'orange' | 'red'): Promise<string> {
  const svg = renderSvg(geometry, lightTheme, stubColor);
  return format === 'svg' ? textToBase64(svg) : svgToPngBase64(svg);
}

async function exportTo(format: 'svg' | 'png', requestId: string, geometry: () => Geometry | undefined, settings: ViewSettings, lightTheme: boolean): Promise<void> {
  const g = geometry();
  if (!g) return;
  try {
    const dataBase64 = await renderExport(format, g, lightTheme, settings.stubColor);
    post({ type: 'export/file', requestId, format, dataBase64 });
  } catch (err) {
    logToExtension('error', `export to ${format} failed: ${err instanceof Error ? err.message : String(err)}`, err instanceof Error ? err.stack : undefined);
  }
}

export function exportMenuItems(_model: DiagramModel, geometry: () => Geometry | undefined, settings: ViewSettings): MenuItem[] {
  return [
    { label: t('Mermaid: copy to clipboard'), onClick: () => post({ type: 'export/mermaid', target: 'clipboard' }) },
    { label: t('Mermaid: save as…'), onClick: () => post({ type: 'export/mermaid', target: 'file' }) },
    { label: t('SVG…'), onClick: () => void exportTo('svg', `menu-${++menuRequest}`, geometry, settings, settings.exportLightTheme) },
    { label: t('PNG…'), onClick: () => void exportTo('png', `menu-${++menuRequest}`, geometry, settings, settings.exportLightTheme) },
  ];
}

export function handleExportRender(msg: Extract<ToWebview, { type: 'export/render' }>, geometry: () => Geometry | undefined, _model: () => DiagramModel | null, settings: ViewSettings): Promise<void> {
  return exportTo(msg.format, msg.requestId, geometry, settings, msg.lightTheme);
}

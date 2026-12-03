// Typed wrapper around `acquireVsCodeApi` (ARCH-02: the webview talks to the extension only via postMessage).
import type { ToExtension, ToWebview } from '../shared/protocol';

/** Persisted webview state (FR-E5): `vscode.setState({ scopeKey, viewport, selected })`. */
export interface WebviewState {
  scopeKey?: string;
  viewport?: { x: number; y: number; zoom: number };
  selected?: string | null;
  toolbarExpanded?: boolean;
}

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

const api: VsCodeApi = acquireVsCodeApi();

export function post(message: ToExtension): void {
  api.postMessage(message);
}

export function onMessage(handler: (message: ToWebview) => void): () => void {
  const listener = (e: MessageEvent<unknown>): void => {
    const data = e.data;
    if (typeof data === 'object' && data !== null && typeof (data as { type?: unknown }).type === 'string') {
      handler(data as ToWebview);
    }
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

export function getState(): WebviewState {
  const s = api.getState();
  return typeof s === 'object' && s !== null ? s : {};
}

export function setState(patch: WebviewState): void {
  api.setState({ ...getState(), ...patch });
}

/** Sends an error / warning to the extension log (FR-E9). */
export function logToExtension(level: 'info' | 'warn' | 'error', message: string, stack?: string): void {
  post({ type: 'log', level, message, stack });
}

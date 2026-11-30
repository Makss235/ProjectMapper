import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { CompareApp } from './app/CompareApp';
import '@xyflow/react/dist/base.css';
import './styles/base.css';
import './styles/app.css';
import { logToExtension } from './vscode-api';

// FR-E9: unhandled webview errors go to the extension log.
window.addEventListener('error', (e: ErrorEvent) => {
  const err: unknown = e.error;
  logToExtension('error', e.message, err instanceof Error ? err.stack : undefined);
});
window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
  const reason: unknown = e.reason;
  logToExtension('error', reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : undefined);
});

const panel = document.body.dataset.panel === 'compare' ? 'compare' : 'main';
const container = document.getElementById('root');
if (container) {
  createRoot(container).render(panel === 'compare' ? <CompareApp /> : <App panel={panel} />);
}

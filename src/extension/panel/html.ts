// Webview HTML with the CSP from FR-E6 and a per-load nonce.
import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export function getNonce(): string {
  return randomBytes(16).toString('hex');
}

/** FR-E6: `localResourceRoots = [dist/webview, assets]`. */
export function localResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
  return [vscode.Uri.joinPath(extensionUri, 'dist', 'webview'), vscode.Uri.joinPath(extensionUri, 'assets')];
}

export function panelIconPath(extensionUri: vscode.Uri): { light: vscode.Uri; dark: vscode.Uri } {
  return {
    light: vscode.Uri.joinPath(extensionUri, 'media', 'icon-light.svg'),
    dark: vscode.Uri.joinPath(extensionUri, 'media', 'icon-dark.svg'),
  };
}

export function contentSecurityPolicy(webview: vscode.Webview, nonce: string): string {
  const src = webview.cspSource;
  return [
    `default-src 'none'`,
    `script-src 'nonce-${nonce}'`,
    `style-src ${src} 'unsafe-inline'`,
    `img-src ${src} data:`,
    `font-src ${src}`,
    `worker-src ${src} blob:`,
    `connect-src ${src}`,
  ].join('; ');
}

const escapeAttr = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface HtmlOptions {
  panel: 'main' | 'compare';
  title: string;
  lang: string;
}

export function buildHtml(webview: vscode.Webview, extensionUri: vscode.Uri, opts: HtmlOptions): string {
  const nonce = getNonce();
  const asset = (name: string): string =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', name)).toString();
  return `<!DOCTYPE html>
<html lang="${escapeAttr(opts.lang)}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${escapeAttr(contentSecurityPolicy(webview, nonce))}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeAttr(opts.title)}</title>
<link rel="stylesheet" href="${escapeAttr(asset('webview.css'))}">
</head>
<body data-panel="${opts.panel}" data-worker-uri="${escapeAttr(asset('layout.worker.js'))}">
<div id="root"></div>
<script type="module" nonce="${nonce}" src="${escapeAttr(asset('webview.js'))}"></script>
</body>
</html>`;
}

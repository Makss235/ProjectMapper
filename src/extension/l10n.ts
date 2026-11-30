// FR-E7: localization wrapper. Keys are English source strings (`vscode.l10n.t` convention);
// Russian translations live in `l10n/bundle.l10n.ru.json`. The same bundle is sent to the webview
// as `init.strings`, so webview code uses the same keys.
import * as vscode from 'vscode';
import { createLocalizer, type Localizer } from '../core/l10n';
import type { PluralName } from '../shared/protocol';

export function t(message: string, ...args: Array<string | number | boolean>): string {
  return vscode.l10n.t(message, ...args);
}

let cached: Localizer | undefined;

/** Localizer for core (validation messages, draft labels, subtitles…). */
export function localizer(): Localizer {
  cached ??= createLocalizer(vscode.l10n.bundle, vscode.env.language);
  return cached;
}

export function plural(n: number, name: PluralName): string {
  return localizer().plural(n, name);
}

/** Strings for `init.strings` (empty for English — the webview falls back to the keys). */
export function webviewStrings(): Record<string, string> {
  return { ...(vscode.l10n.bundle ?? {}) };
}

export function locale(): string {
  return vscode.env.language;
}

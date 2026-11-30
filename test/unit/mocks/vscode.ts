// Minimal `vscode` stand-in for unit tests of extension-layer logic (aliased in vitest.config.mts).
// Only what those tests touch is implemented; integration tests run against the real API.
type Listener<T> = (e: T) => unknown;

export class EventEmitter<T> {
  private listeners = new Set<Listener<T>>();
  readonly fired: T[] = [];
  event = (l: Listener<T>): { dispose(): void } => {
    this.listeners.add(l);
    return { dispose: () => this.listeners.delete(l) };
  };
  fire(e: T): void {
    this.fired.push(e);
    for (const l of [...this.listeners]) l(e);
  }
  dispose(): void {
    this.listeners.clear();
  }
}

export class ThemeColor {
  constructor(readonly id: string) {}
}
export class ThemeIcon {
  constructor(readonly id: string, readonly color?: ThemeColor) {}
}
export class MarkdownString {
  value = '';
  supportThemeIcons = false;
  appendText(s: string): this { this.value += s; return this; }
  appendMarkdown(s: string): this { this.value += s; return this; }
  appendCodeblock(s: string): this { this.value += `\n\`\`\`\n${s}\n\`\`\`\n`; return this; }
}
export enum TreeItemCollapsibleState { None = 0, Collapsed = 1, Expanded = 2 }
export class TreeItem {
  id?: string;
  description?: string;
  tooltip?: unknown;
  iconPath?: unknown;
  contextValue?: string;
  command?: { command: string; title: string; arguments?: unknown[] };
  resourceUri?: unknown;
  constructor(readonly label: string, readonly collapsibleState: TreeItemCollapsibleState = TreeItemCollapsibleState.None) {}
}
export const l10n = { t: (m: string, ...args: Array<string | number | boolean>): string => m.replace(/\{(\d+)\}/g, (x, i: string) => String(args[Number(i)] ?? x)), bundle: undefined };
export const env = { language: 'en' };

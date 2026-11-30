// FR-E10: context keys set via `setContext`.
import * as vscode from 'vscode';

export type ContextKey =
  | 'projectMapper.ready'
  | 'projectMapper.noFiles'
  | 'projectMapper.gitAvailable'
  | 'projectMapper.draftCount'
  | 'projectMapper.hasApplySnapshot'
  | 'projectMapper.testsVisible'
  | 'projectMapper.panelFocused';

const current = new Map<ContextKey, unknown>();

export function setContextKey(key: ContextKey, value: boolean | number): void {
  if (current.get(key) === value) return;
  current.set(key, value);
  void vscode.commands.executeCommand('setContext', key, value);
}

export function getContextKey(key: ContextKey): unknown {
  return current.get(key);
}

// Typed access to `projectMapper.*` settings (§8 configuration).
import * as vscode from 'vscode';
import { PYTHON_DEFAULT_EXCLUDE, PYTHON_TEST_GLOBS } from '../core/languages/python/defaults';
import type { ViewSettings } from '../shared/protocol';

export const SETTINGS_SECTION = 'projectMapper';

export interface Settings {
  sourceRoots: string[];
  exclude: string[];
  includeTests: boolean;
  showDunderMethods: boolean;
  showExternalBases: boolean;
  showDependencies: boolean;
  semanticZoom: boolean;
  stubColor: 'orange' | 'red';
  stubBody: 'pass' | 'raise' | 'ellipsis';
  saveAfterApply: boolean;
  exportLightTheme: boolean;
  gitShowStatus: boolean;
}

/** Default value of `projectMapper.exclude` (FR-A1.3). */
export const DEFAULT_EXCLUDE: readonly string[] = PYTHON_DEFAULT_EXCLUDE;

/** Test file patterns hidden when `includeTests = false` (FR-A1.3). */
export const TEST_PATTERNS: readonly string[] = PYTHON_TEST_GLOBS;

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function stringArray(v: unknown, fallback: readonly string[]): string[] {
  return isStringArray(v) ? [...v] : [...fallback];
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

export function readSettings(scope?: vscode.ConfigurationScope): Settings {
  const c = vscode.workspace.getConfiguration(SETTINGS_SECTION, scope);
  const bool = (key: string, fallback: boolean): boolean => {
    const v = c.get<unknown>(key);
    return typeof v === 'boolean' ? v : fallback;
  };
  return {
    sourceRoots: stringArray(c.get<unknown>('sourceRoots'), []),
    exclude: stringArray(c.get<unknown>('exclude'), DEFAULT_EXCLUDE),
    includeTests: bool('includeTests', false),
    showDunderMethods: bool('showDunderMethods', false),
    showExternalBases: bool('showExternalBases', false),
    showDependencies: bool('showDependencies', false),
    semanticZoom: bool('semanticZoom', true),
    stubColor: oneOf(c.get<unknown>('stubColor'), ['orange', 'red'] as const, 'orange'),
    stubBody: oneOf(c.get<unknown>('codegen.stubBody'), ['pass', 'raise', 'ellipsis'] as const, 'pass'),
    saveAfterApply: bool('codegen.saveAfterApply', true),
    exportLightTheme: bool('export.lightTheme', true),
    gitShowStatus: bool('git.showStatus', true),
  };
}

export function toViewSettings(s: Settings, readOnly: boolean): ViewSettings {
  return { semanticZoom: s.semanticZoom, stubColor: s.stubColor, exportLightTheme: s.exportLightTheme, readOnly };
}

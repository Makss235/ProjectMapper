// §5.6 — Storage formats: `.diagrams/` in the repository and workspace storage.
import type { Positions, Scope } from './diagram-model';
import type { Draft } from './draft';
import type { Diagnostic, FQN, ProjectIR } from './ir';

// ── §5.6.1 `.diagrams/` (versioned, in the repository) ─────────────────────

export interface Manifest {
  version: 1; language: ProjectIR['language']; sourceRoots?: string[]; exclude?: string[];
  diagrams: { id: string; type: 'uml-class'; title: string; file: string }[];
}
export interface CustomDiagram { version: 1; id: string; type: 'uml-class'; title: string; elements: FQN[] }
export interface NotesFile { version: 1; notes: Record<FQN, string> }

// ── §5.6.2 Workspace storage (`context.storageUri`, outside the repository) ─
// Auxiliary types for the files listed in §5.6.2.

/** `ir-cache.json`. Reset when `extensionVersion` changes. `fileIR` is the serialized FileIR.
 *  `sourceRoots`: roots the FQNs were computed with (another set invalidates the cache);
 *  `syntaxErrors`: the file currently fails to parse and `fileIR` is its last good version (FR-A1.8). */
export interface IrCacheFile {
  version: number;
  extensionVersion: string;
  sourceRoots?: string[];
  files: Record<string, { mtime: number; size: number; fileIR: unknown; syntaxErrors?: Diagnostic[] }>;
}

/** `draft.json` */
export type DraftFile = Draft;

/** `apply-snapshot.json`. `before: null` — the file was created by the apply. */
export interface ApplySnapshot {
  appliedAt: string;
  files: Record<string, { before: string | null; afterHash: string }>;
}

/** `positions.json` */
export type PositionsFile = Record<string, Positions>;

/** One entry of the Panel navigation history (FR-B1.3). */
export interface HistoryEntry {
  scope: Scope;
  viewport?: { x: number; y: number; zoom: number };
  selected?: FQN | null;
}

/** `workspaceState['ui']` */
export interface UiState {
  lastScope?: Scope;
  history?: HistoryEntry[];
  selectedRoot?: string;
}

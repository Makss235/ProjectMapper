// §5.5 — Messages webview ↔ extension (ARCH-02: the only channel between them).
import type { DiagramModel, DraftMark, GitMark, Positions, Scope } from './diagram-model';
import type { DraftOp, ValidationResult } from './draft';
import type { ElementKind, FQN, ImplStatus, Param } from './ir';

export const PROTOCOL_VERSION = 1;

/** Webview → Extension */
export type ToExtension =
  | { type: 'ready'; panel: 'main' | 'compare' }
  | { type: 'navigate'; scope: Scope; focus?: FQN }
  | { type: 'select'; fqn: FQN | null }
  | { type: 'openInEditor'; fqn: FQN }
  | { type: 'search'; requestId: string; query: string }
  | { type: 'positions/save'; scopeKey: string; positions: Positions }
  | { type: 'positions/reset'; scopeKey: string }
  | { type: 'draft/add'; requestId: string; op: DraftOp }
  | { type: 'draft/remove'; opId: string }
  | { type: 'draft/undo' } | { type: 'draft/redo' }
  | { type: 'draft/apply' } | { type: 'draft/discardAll' }
  | { type: 'note/save'; fqn: FQN; text: string }           // пустой text = удалить
  | { type: 'diagram/create'; title: string }
  | { type: 'diagram/addElements'; diagramId: string; fqns: FQN[] }
  | { type: 'diagram/removeElement'; diagramId: string; fqn: FQN }
  | { type: 'export/mermaid'; target: 'clipboard' | 'file' }
  | { type: 'export/file'; requestId: string; format: 'svg' | 'png'; dataBase64: string }
  | { type: 'compare/navigate'; scope: Scope }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string; stack?: string };

/** Extension → Webview */
export type ToWebview =
  | { type: 'init'; protocol: number; settings: ViewSettings; strings: Record<string, string>; locale: string }
  | { type: 'diagram/show'; model: DiagramModel; positions: Positions; focus?: FQN; resetViewport: boolean }
  | { type: 'diagram/update'; model: DiagramModel }                 // без сброса камеры
  | { type: 'details'; details: ElementDetails | null }
  | { type: 'search/results'; requestId: string; hits: SearchHit[] }
  | { type: 'draft/state'; count: number; conflicts: number; canApply: boolean }
  | { type: 'draft/validation'; requestId: string; result: ValidationResult }
  | { type: 'focus'; fqn: FQN }
  | { type: 'export/render'; requestId: string; format: 'svg' | 'png'; lightTheme: boolean }
  | { type: 'settings/changed'; settings: ViewSettings }
  | { type: 'compare/show'; left: DiagramModel; right: DiagramModel; positions: Positions;
      leftLabel: string; rightLabel: string; summary: CompareSummary };

export interface ViewSettings {
  semanticZoom: boolean; stubColor: 'orange' | 'red'; exportLightTheme: boolean; readOnly: boolean;
}
export interface SearchHit { fqn: FQN; kind: ElementKind; label: string; detail: string; status: ImplStatus; score: number }
export interface CompareSummary { added: number; removed: number; modified: number }

export interface ElementDetails {
  fqn: FQN; kind: ElementKind; name: string;
  location: { file: string; line: number };          // line 1-based для показа
  kindLabel: string;                                 // "класс", "метод" (локализовано)
  status: ImplStatus; progress?: { implemented: number; total: number };
  description?: string; descriptionSource?: 'docstring' | 'comment';
  note?: string;                                     // markdown
  signature?: string;                                // function/method
  params?: Param[]; returnType?: string;
  type?: string; typeInferred?: boolean; defaultValue?: string; fieldScope?: 'class' | 'instance';
  modifiers: string[];                               // локализованные бейджи: "static", "async", "property"…
  decorators: string[];
  visibility: 'public' | 'protected' | 'private';
  bases?: { label: string; fqn?: FQN }[];            // fqn undefined → внешняя
  subclasses?: FQN[];
  members?: { fqn: FQN; label: string; status: ImplStatus; section: 'field' | 'method' }[];
  imports?: FQN[]; importedBy?: FQN[];               // module
  relatedLabels?: Partial<Record<FQN, string>>;
  git?: { mark: GitMark; what?: ('signature' | 'body')[]; removedChildren?: string[] };
  draft?: DraftMark;
}

// ── Auxiliary constants (localization, FR-E7) ───────────────────────────────

/** Nouns with plural forms. Localized via l10n keys `plural.<name>.<Intl.PluralRules category>`. */
export type PluralName = 'classes' | 'modules' | 'functions' | 'changes' | 'conflicts' | 'files' | 'elements';

/** English plural forms (fallback when the bundle has no key). `{0}` is the number. */
export const PLURAL_EN: Readonly<Record<PluralName, { one: string; other: string }>> = {
  classes: { one: '{0} class', other: '{0} classes' },
  modules: { one: '{0} module', other: '{0} modules' },
  functions: { one: '{0} function', other: '{0} functions' },
  changes: { one: '{0} change', other: '{0} changes' },
  conflicts: { one: '{0} conflict', other: '{0} conflicts' },
  files: { one: '{0} file', other: '{0} files' },
  elements: { one: '{0} element', other: '{0} elements' },
};

// §5.2 — Diagram model: what the webview renders. Built only in core (ARCH-04).
import type { FQN, ImplStatus, RelationKind } from './ir';

export type Scope =
  | { kind: 'package'; fqn: FQN }          // уровень «проект» / вложенный пакет
  | { kind: 'module'; fqn: FQN }
  | { kind: 'class'; fqn: FQN }
  | { kind: 'custom'; diagramId: string }  // пользовательская диаграмма (FR-C6)
  | { kind: 'selection'; fqns: FQN[] };    // временная диаграмма из мультивыбора (FR-B1.1)

export type Level = 'package' | 'module' | 'class' | 'custom' | 'selection';

export type GitMark = 'added' | 'modified' | 'removed';
export type DraftMark = 'added' | 'deleted' | 'changed' | 'conflict';

export interface DiagramModel {
  diagramType: 'uml-class';
  scope: Scope;
  scopeKey: string;            // "package:requests" | "module:requests.sessions" | "class:…" | "custom:<id>" | "selection:<hash>"
  level: Level;
  title: string;
  breadcrumbs: { label: string; scope: Scope }[];
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  irVersion: number;
  editable: boolean;           // false для package-уровня и режима сравнения
}

export type NodeKind =
  | 'package' | 'module' | 'class' | 'interface' | 'module-functions' | 'external' | 'missing';

export interface ChipView { id: FQN; label: string; status: ImplStatus; git?: GitMark; draft?: DraftMark }

export interface MemberRow {
  id: FQN;
  section: 'field' | 'method';
  visibility: '+' | '#' | '-';
  text: string;                // "request(method, url, params=None) → Response" | "headers: CaseInsensitiveDict"
  status: ImplStatus;
  isStatic?: boolean;
  isAbstract?: boolean;
  typeInferred?: boolean;
  hasNote?: boolean;
  git?: GitMark;
  draft?: DraftMark;
}

export interface DiagramNode {
  id: string;                  // FQN или служебный id ("<module>#functions", "missing:<fqn>")
  fqn?: FQN;
  kind: NodeKind;
  label: string;
  subtitle?: string;           // локализованная строка ("4 класса", "«abstract»", "requests.adapters")
  stereotype?: 'interface' | 'abstract' | 'dataclass' | 'module' | 'struct' | 'union' | 'enum';
  status: ImplStatus;
  progress?: { implemented: number; total: number };
  chips?: ChipView[];          // module/package-карточки
  members?: MemberRow[];       // class/interface/module-functions
  externalBases?: string[];
  parent?: string;             // вложенность
  hasNote?: boolean;
  hasSyntaxError?: boolean;
  tooltip?: string;            // первая строка описания + первая строка заметки
  git?: GitMark;
  draft?: DraftMark;
  navigable: boolean;          // можно ли войти внутрь
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  kind: RelationKind;
  label?: string;
  multiplicity?: string;
  weight?: number;
  git?: GitMark;
  draft?: DraftMark;
}

export type Positions = Record<string, { x: number; y: number }>;

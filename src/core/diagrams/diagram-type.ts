// §5.4 — Diagram type contract (FR-C4). MVP registers only 'uml-class'.
import type { DiagramModel, GitMark, Scope } from '../../shared/diagram-model';
import type { DraftOp } from '../../shared/draft';
import type { FQN, ProjectIR } from '../../shared/ir';
import type { CustomDiagram } from '../../shared/storage';
import type { DraftOverlay } from '../draft/overlay';

export interface ViewOptions {
  showDunderMethods: boolean; showExternalBases: boolean; showDependencies: boolean;
  plural: (n: number, forms: 'classes' | 'modules' | 'functions') => string; // локализация
}
export interface DiagramType {
  readonly id: 'uml-class';
  buildModel(ir: ProjectIR, scope: Scope, opts: ViewOptions, ctx: BuildContext): DiagramModel;
  toMermaid(model: DiagramModel, opts: { colorByStatus: boolean }): string;
  readonly supportedOps: DraftOp['op'][];
}
export interface BuildContext {
  customDiagram?: CustomDiagram;               // для scope.kind === 'custom'
  overlay?: DraftOverlay;                      // наложение черновика (FR-C1)
  git?: Map<FQN, GitMark>;                     // FR-B6
  notes?: ReadonlySet<FQN>;                    // у кого есть заметка
}

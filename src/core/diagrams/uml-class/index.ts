// FR-C4 — the UML class diagram type (the only type registered in the MVP).
import type { DiagramModel, Scope } from '../../../shared/diagram-model';
import type { DraftOp } from '../../../shared/draft';
import type { ProjectIR } from '../../../shared/ir';
import { englishLocalizer, type Localizer } from '../../l10n';
import type { BuildContext, DiagramType, ViewOptions } from '../diagram-type';
import { overlaidIr, type DraftOverlay } from '../../draft/overlay';
import { UmlModelBuilder } from './build-model';
import { toMermaid } from './mermaid';

export class UmlClassDiagramType implements DiagramType {
  readonly id = 'uml-class' as const;
  readonly supportedOps: DraftOp['op'][] = ['addModule', 'addClass', 'addMethod', 'addField', 'addBase', 'removeBase', 'delete', 'rename', 'changeSignature', 'changeFieldType'];

  constructor(private readonly l10n: Localizer = englishLocalizer) {}

  buildModel(ir: ProjectIR, scope: Scope, opts: ViewOptions, ctx: BuildContext): DiagramModel {
    const overlay = ctx.overlay;
    if (!overlay) return new UmlModelBuilder(ir, opts, ctx, this.l10n).build(scope);
    // FR-C1.5: build on the IR with the draft applied, then mark nodes, rows, chips and edges.
    const model = new UmlModelBuilder(overlaidIr(ir, overlay), opts, ctx, this.l10n).build(scope);
    return applyDraftMarks(model, overlay);
  }

  toMermaid(model: DiagramModel, opts: { colorByStatus: boolean }): string {
    return toMermaid(model, opts);
  }
}

/** Copies `DraftMark`s of the overlay onto the model. */
export function applyDraftMarks(model: DiagramModel, o: DraftOverlay): DiagramModel {
  const marks = o.marks;
  const nodes = model.nodes.map((n) => {
    const draft = n.fqn !== undefined && n.kind !== 'module-functions' ? marks.get(n.fqn) : undefined;
    const members = n.members?.map((m) => (marks.has(m.id) ? { ...m, draft: marks.get(m.id) } : m));
    const chips = n.chips?.map((c) => (marks.has(c.id) ? { ...c, draft: marks.get(c.id) } : c));
    return { ...n, ...(draft ? { draft } : {}), ...(members ? { members } : {}), ...(chips ? { chips } : {}) };
  });
  const added = new Set(o.addedRelations.map((r) => r.id));
  const edges = model.edges.map((e) => (added.has(e.id) ? { ...e, draft: 'added' as const } : o.removedRelations.has(e.id) ? { ...e, draft: 'deleted' as const } : e));
  return { ...model, nodes, edges };
}

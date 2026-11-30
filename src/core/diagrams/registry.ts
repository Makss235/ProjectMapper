// FR-C4 — registry of diagram types. Panel, storages and the draft use types only through it.
import type { Localizer } from '../l10n';
import type { DiagramType } from './diagram-type';
import { UmlClassDiagramType } from './uml-class';

export type DiagramTypeId = DiagramType['id'];

/** Types shown in the Panel header; only `uml-class` is available in the MVP (NG-02). */
export const DIAGRAM_TYPE_CHOICES = [
  { id: 'uml-class', label: 'Class diagram', available: true },
  { id: 'use-case', label: 'Use case', available: false },
  { id: 'c4', label: 'C4', available: false },
] as const;

export function createDiagramTypes(l10n: Localizer): Map<string, DiagramType> {
  const types = new Map<string, DiagramType>();
  const uml = new UmlClassDiagramType(l10n);
  types.set(uml.id, uml);
  return types;
}

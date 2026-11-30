import { englishLocalizer } from '../../../src/core/l10n';
import type { ViewOptions } from '../../../src/core/diagrams/diagram-type';
import { UmlClassDiagramType } from '../../../src/core/diagrams/uml-class';

export const uml = new UmlClassDiagramType(englishLocalizer);

export function viewOptions(patch: Partial<ViewOptions> = {}): ViewOptions {
  return { showDunderMethods: false, showExternalBases: false, showDependencies: false, plural: (n, f) => englishLocalizer.plural(n, f), ...patch };
}

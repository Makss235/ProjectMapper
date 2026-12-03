import type { DiagramEdge } from '../../../shared/diagram-model';
import { t } from '../../l10n';

export const RELATION_KINDS = ['inheritance', 'realization', 'association', 'dependency', 'import'] as const;

export const TRIANGLE = 'M1,1 L11,6 L1,11 Z';
export const ARROW = 'M1,1 L11,6 L1,11';

export function relationLabel(kind: DiagramEdge['kind']): string {
  switch (kind) {
    case 'inheritance': return t('Inheritance');
    case 'realization': return t('Realization');
    case 'association': return t('Association');
    case 'dependency': return t('Dependency');
    case 'import': return t('Import');
  }
}

export function isTriangle(kind: DiagramEdge['kind']): boolean {
  return kind === 'inheritance' || kind === 'realization';
}

export function edgeWidth(kind: DiagramEdge['kind'], weight = 1): number {
  if (isTriangle(kind)) return 1.5;
  if (kind === 'import') return 1.15 + Math.min(0.25, Math.log2(Math.max(1, weight)) * 0.12);
  return kind === 'association' ? 1.35 : 1.2;
}

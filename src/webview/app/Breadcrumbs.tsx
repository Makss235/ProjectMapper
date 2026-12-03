// FR-B1.3 — breadcrumbs from DiagramModel.breadcrumbs; every segment is clickable.
import type { DiagramModel, Scope } from '../../shared/diagram-model';
import { Icon } from '../icons/Icon';
import { t } from '../l10n';

export function Breadcrumbs({ model, onNavigate }: { model: DiagramModel | null; onNavigate(scope: Scope): void }): JSX.Element {
  const crumbs = model?.breadcrumbs ?? [];
  return (
    <nav className="pm-breadcrumbs" aria-label={t('Breadcrumbs')}>
      {crumbs.map((c, i) => (
        <span key={`${i}:${c.label}`} className="pm-crumb-wrap">
          {i > 0 && <Icon name="chevron-right" className="pm-crumb-sep" />}
          {i === crumbs.length - 1 ? (
            <span className="pm-crumb pm-crumb-current" aria-current="page">{c.label}</span>
          ) : (
            <button type="button" className="pm-crumb" onClick={() => onNavigate(c.scope)} title={c.label} aria-label={c.label}>{c.label}</button>
          )}
        </span>
      ))}
    </nav>
  );
}

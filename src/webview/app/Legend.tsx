// FR-B5.3 — collapsible legend (bottom right, above the mini map).
import { useId, useState } from 'react';
import { Icon } from '../icons/Icon';
import { t } from '../l10n';
import { StatusDot } from '../canvas/nodes/parts';
import { ARROW, edgeWidth, isTriangle, relationLabel, RELATION_KINDS, TRIANGLE } from '../canvas/edges/edge-style';

export function Legend(): JSX.Element {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div className="pm-legend">
      <button type="button" className="pm-legend-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-controls={bodyId}>
        {t('Legend')} <Icon name="chevron-up" />
      </button>
      <div id={bodyId} className="pm-legend-body" aria-hidden={!open} tabIndex={open ? 0 : -1}>
        <div className="pm-legend-row"><StatusDot status="implemented" /> {t('Implemented')}</div>
        <div className="pm-legend-row"><StatusDot status="partial" /> {t('Partially implemented')}</div>
        <div className="pm-legend-row"><StatusDot status="stub" /> {t('Stub')}</div>
        <div className="pm-legend-row"><StatusDot status="abstract" /> {t('Abstract')}</div>
        <div className="pm-legend-sep" />
        {RELATION_KINDS.map((kind) => (
          <div className="pm-legend-row" key={kind}>
            <svg width="44" height="12" aria-hidden="true" className={`pm-legend-sample pm-edge-${kind}`}>
              <line x1="1" y1="6" x2="42" y2="6" strokeWidth={edgeWidth(kind)} />
              <path d={isTriangle(kind) ? TRIANGLE : ARROW} transform="translate(31 0)"
                className={`pm-edge-marker${isTriangle(kind) ? ' pm-marker-hollow' : ''}`} />
            </svg>
            {relationLabel(kind)}
          </div>
        ))}
      </div>
    </div>
  );
}

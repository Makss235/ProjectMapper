// FR-B5.3 — collapsible legend (bottom right, above the mini map).
import { useState } from 'react';
import { t } from '../l10n';
import { StatusDot } from '../canvas/nodes/parts';

export function Legend(): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div className={`pm-legend${open ? ' pm-open' : ''}`}>
      <button type="button" className="pm-legend-toggle" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t('Legend')} title={t('Legend')}>
        {t('Legend')} {open ? '▾' : '▸'}
      </button>
      {open && (
        <div className="pm-legend-body">
          <div className="pm-legend-row"><StatusDot status="implemented" /> {t('Implemented')}</div>
          <div className="pm-legend-row"><StatusDot status="partial" /> {t('Partially implemented')}</div>
          <div className="pm-legend-row"><StatusDot status="stub" /> {t('Stub')}</div>
          <div className="pm-legend-row"><StatusDot status="abstract" /> {t('Abstract')}</div>
          <div className="pm-legend-sep" />
          <div className="pm-legend-row"><svg width="36" height="10" aria-hidden="true"><line x1="0" y1="5" x2="28" y2="5" className="pm-edge-color" /><path d="M28,1 L36,5 L28,9 Z" className="pm-edge-color pm-marker-hollow" /></svg> {t('Inheritance')}</div>
          <div className="pm-legend-row"><svg width="36" height="10" aria-hidden="true"><line x1="0" y1="5" x2="28" y2="5" className="pm-edge-color" strokeDasharray="6 4" /><path d="M28,1 L36,5 L28,9 Z" className="pm-edge-color pm-marker-hollow" /></svg> {t('Realization')}</div>
          <div className="pm-legend-row"><svg width="36" height="10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" className="pm-edge-color" /><path d="M28,1 L35,5 L28,9" className="pm-edge-color pm-marker-open" /></svg> {t('Association')}</div>
          <div className="pm-legend-row"><svg width="36" height="10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" className="pm-edge-color" strokeDasharray="6 4" /><path d="M28,1 L35,5 L28,9" className="pm-edge-color pm-marker-open" /></svg> {t('Dependency')}</div>
          <div className="pm-legend-row"><svg width="36" height="10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" className="pm-edge-color" strokeDasharray="4 4" /><path d="M28,1 L35,5 L28,9" className="pm-edge-color pm-marker-open" /></svg> {t('Import')}</div>
        </div>
      )}
    </div>
  );
}

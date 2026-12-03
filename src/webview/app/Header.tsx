// §7.2 — header: logo + title (→ project level), breadcrumbs, diagram type (FR-C4), search,
// back / forward, re-layout, export menu.
import { useState, type RefObject } from 'react';
import type { DiagramModel, Scope } from '../../shared/diagram-model';
import type { SearchHit } from '../../shared/protocol';
import { Icon } from '../icons/Icon';
import { t } from '../l10n';
import { Breadcrumbs } from './Breadcrumbs';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { SearchBox, type SearchBoxHandle } from './SearchBox';

export interface HeaderProps {
  model: DiagramModel | null;
  narrow: boolean;
  canBack: boolean;
  canForward: boolean;
  hits: SearchHit[];
  searchRef: RefObject<SearchBoxHandle>;
  onNavigate(scope: Scope): void;
  onHome(): void;
  onBack(): void;
  onForward(): void;
  onRelayout(): void;
  onQuery(q: string): void;
  onPick(hit: SearchHit): void;
  onAddHit?: (hit: SearchHit) => void;
  exportItems: MenuItem[];
}

export function Header(p: HeaderProps): JSX.Element {
  const [exportMenu, setExportMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <header className="pm-header">
      <button type="button" className="pm-logo-btn" onClick={p.onHome} aria-label={t('Project level')} title={t('Project level')}>
        <span className="pm-logo" aria-hidden="true" />
        {!p.narrow && <span className="pm-title">{t('Project Mapper')}</span>}
      </button>
      <Breadcrumbs model={p.model} onNavigate={p.onNavigate} />
      <div className="pm-select-wrap">
        <select className="pm-type-select" aria-label={t('Diagram type')} title={t('Diagram type')} value="uml-class" onChange={() => undefined}>
          <option value="uml-class">{t('Class diagram')}</option>
          <option value="use-case" disabled>{t('Use case (soon)')}</option>
          <option value="c4" disabled>{t('C4 (soon)')}</option>
        </select>
        <Icon name="chevron-down" />
      </div>
      <SearchBox ref={p.searchRef} hits={p.hits} onQuery={p.onQuery} onPick={p.onPick} compact={p.narrow} onAdd={p.onAddHit} />
      <div className="pm-header-actions">
        <button type="button" className="pm-icon-btn" disabled={!p.canBack} onClick={p.onBack} aria-label={t('Back (Alt+←)')} title={t('Back (Alt+←)')}><Icon name="arrow-left" /></button>
        <button type="button" className="pm-icon-btn" disabled={!p.canForward} onClick={p.onForward} aria-label={t('Forward (Alt+→)')} title={t('Forward (Alt+→)')}><Icon name="arrow-right" /></button>
        <button type="button" className="pm-icon-btn" onClick={p.onRelayout} aria-label={t('Rebuild layout')} title={t('Rebuild layout')}><Icon name="refresh" /></button>
        <button
          type="button"
          className="pm-icon-btn pm-export-btn"
          disabled={p.exportItems.length === 0}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setExportMenu({ x: r.right - 200, y: r.bottom + 2 });
          }}
          aria-label={t('Export')}
          title={t('Export')}
          aria-haspopup="menu"
          aria-expanded={exportMenu !== null}
        >
          <Icon name="desktop-download" />
          <span>{t('Export')}</span>
        </button>
      </div>
      {exportMenu && <ContextMenu x={exportMenu.x} y={exportMenu.y} items={p.exportItems} onClose={() => setExportMenu(null)} />}
    </header>
  );
}

// FR-B1.4 — search in the Panel header: debounce 150 ms, ↑/↓/Enter/Esc, Ctrl/Cmd+F focuses it.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { SearchHit } from '../../shared/protocol';
import { Icon, kindIcons } from '../icons/Icon';
import { t } from '../l10n';
import { StatusDot } from '../canvas/nodes/parts';

export interface SearchBoxHandle {
  focus(): void;
}

export const SearchBox = forwardRef<SearchBoxHandle, { hits: SearchHit[]; onQuery(q: string): void; onPick(hit: SearchHit): void; compact: boolean; onAdd?: (hit: SearchHit) => void }>(
  function SearchBox({ hits, onQuery, onPick, compact, onAdd }, ref) {
    const [value, setValue] = useState('');
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [expanded, setExpanded] = useState(!compact);
    const input = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => ({ focus: () => { setExpanded(true); requestAnimationFrame(() => input.current?.focus()); } }));
    useEffect(() => setExpanded(!compact), [compact]);
    useEffect(() => {
      const timer = setTimeout(() => onQuery(value), 150);
      return () => clearTimeout(timer);
    }, [value, onQuery]);
    useEffect(() => setActive(0), [hits]);

    const pick = (hit: SearchHit | undefined): void => {
      if (!hit) return;
      onPick(hit);
      setOpen(false);
      input.current?.blur();
    };

    if (!expanded) {
      return <button type="button" className="pm-icon-btn pm-search-toggle" onClick={() => { setExpanded(true); requestAnimationFrame(() => input.current?.focus()); }} aria-label={t('Search')} title={t('Search')}><Icon name="search" /></button>;
    }
    return (
      <div
        className={`pm-search${compact ? ' pm-search-compact' : ''}`}
        role="combobox"
        aria-expanded={open && hits.length > 0}
        aria-haspopup="listbox"
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget)) return;
          setOpen(false);
          if (compact) setExpanded(false);
        }}
      >
        <input
          ref={input}
          className="pm-search-input"
          type="search"
          value={value}
          placeholder={t('Search…')}
          aria-label={t('Search')}
          title={t('Search')}
          onChange={(e) => { setValue(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); pick(hits[active]); }
            else if (e.key === 'Escape') { e.preventDefault(); setValue(''); setOpen(false); input.current?.blur(); }
            e.stopPropagation();
          }}
        />
        {value !== '' && (
          <button type="button" className="pm-icon-btn pm-search-clear" aria-label={t('Clear search')} title={t('Clear search')}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { setValue(''); input.current?.focus(); }}>
            <Icon name="close" />
          </button>
        )}
        {open && value.trim() !== '' && (
          <ul className="pm-search-results" role="listbox" aria-label={t('Search results')}>
            {hits.length === 0 && <li className="pm-search-empty">{t('Nothing found')}</li>}
            {hits.map((h, i) => (
              <li
                key={h.fqn}
                role="option"
                aria-selected={i === active}
                className={`pm-search-hit${i === active ? ' pm-active' : ''}`}
                onMouseDown={(e) => { e.preventDefault(); pick(h); }}
                onMouseEnter={() => setActive(i)}
              >
                <Icon name={kindIcons[h.kind]} className="pm-hit-icon" />
                <span className="pm-hit-label">{h.label}</span>
                <span className="pm-hit-detail">{h.detail}</span>
                <StatusDot status={h.status} />
                {onAdd && (h.kind === 'class' || h.kind === 'interface') && (
                  <button type="button" className="pm-icon-btn pm-hit-add" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); onAdd(h); }} aria-label={t('Add to diagram')} title={t('Add to diagram')}><Icon name="add" /></button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  },
);

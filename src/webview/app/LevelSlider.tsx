// FR-B1.3 — level / zoom slider: marks «Project · Module · Class»; position = level + zoom
// inside the level's segment. Dragging inside a segment zooms; beyond a mark or a click on a mark
// changes the level (down → descend target, up → parent). Custom / selection: zoom only.
import { useRef } from 'react';
import type { Level } from '../../shared/diagram-model';
import { Icon } from '../icons/Icon';
import { t } from '../l10n';

const LEVELS: Array<{ level: Level; label: () => string }> = [
  { level: 'package', label: () => t('Project') },
  { level: 'module', label: () => t('Module') },
  { level: 'class', label: () => t('Class') },
];

export interface LevelSliderProps {
  level: Level;
  zoom: number;
  minZoom: number;
  maxZoom: number;
  canDescend: boolean;
  canAscend: boolean;
  onZoom(zoom: number): void;
  onLevel(direction: 'up' | 'down'): void;
  onZoomIn(): void;
  onZoomOut(): void;
  onFit(): void;
}

function zoomToFraction(z: number, min: number, max: number): number {
  return Math.min(1, Math.max(0, (z - min) / (max - min)));
}

export function LevelSlider(p: LevelSliderProps): JSX.Element {
  const track = useRef<HTMLDivElement>(null);
  const levelIndex = LEVELS.findIndex((l) => l.level === p.level);
  const withLevels = levelIndex >= 0;
  const segments = withLevels ? LEVELS.length : 1;
  const segIndex = withLevels ? levelIndex : 0;
  const position = (segIndex + zoomToFraction(p.zoom, p.minZoom, p.maxZoom)) / segments;

  const fromPointer = (clientX: number, commit: boolean): void => {
    const el = track.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * segments;
    if (withLevels && x < segIndex) {
      if (commit && p.canAscend) p.onLevel('up');
      return;
    }
    if (withLevels && x >= segIndex + 1) {
      if (commit && p.canDescend) p.onLevel('down');
      return;
    }
    const frac = x - segIndex;
    p.onZoom(p.minZoom + frac * (p.maxZoom - p.minZoom));
  };

  return (
    <div className="pm-slider" role="group" aria-label={t('Level and zoom')}>
      <button type="button" className="pm-icon-btn" onClick={p.onZoomOut} aria-label={t('Zoom out')} title={t('Zoom out')}><Icon name="zoom-out" /></button>
      <div className="pm-slider-body">
        <div
          ref={track}
          className="pm-slider-track"
          role="slider"
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position * 100)}
          aria-label={t('Level and zoom')}
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            fromPointer(e.clientX, false);
          }}
          onPointerMove={(e) => {
            if (e.buttons & 1) fromPointer(e.clientX, false);
          }}
          onPointerUp={(e) => fromPointer(e.clientX, true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') p.onZoomIn();
            else if (e.key === 'ArrowLeft') p.onZoomOut();
          }}
        >
          {withLevels && LEVELS.slice(1).map((l, i) => <div key={l.level} className="pm-slider-mark" style={{ left: `${((i + 1) / segments) * 100}%` }} />)}
          <div className="pm-slider-thumb" style={{ left: `${position * 100}%` }} />
        </div>
        {withLevels && (
          <div className="pm-slider-labels">
            {LEVELS.map((l, i) => {
              const enabled = i === segIndex || (i < segIndex ? p.canAscend : p.canDescend);
              return (
                <button
                  key={l.level}
                  type="button"
                  className={`pm-slider-label${i === segIndex ? ' pm-current' : ''}`}
                  style={{ left: `${((i + 0.5) / segments) * 100}%` }}
                  disabled={!enabled}
                  onClick={() => { if (i < segIndex) p.onLevel('up'); else if (i > segIndex) p.onLevel('down'); }}
                  aria-label={l.label()}
                  title={l.label()}
                >
                  {l.label()}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <button type="button" className="pm-icon-btn" onClick={p.onZoomIn} aria-label={t('Zoom in')} title={t('Zoom in')}><Icon name="zoom-in" /></button>
      <button type="button" className="pm-icon-btn" onClick={p.onFit} aria-label={t('Fit to view')} title={t('Fit to view')}><Icon name="screen-full" /></button>
    </div>
  );
}

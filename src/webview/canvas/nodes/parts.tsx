// Small building blocks of nodes: status dot (FR-B5.3), git badge, progress bar.
import type { GitMark } from '../../../shared/diagram-model';
import type { ImplStatus } from '../../../shared/ir';
import { Icon } from '../../icons/Icon';
import { t } from '../../l10n';

export function statusText(status: ImplStatus): string {
  switch (status) {
    case 'implemented': return t('Implemented');
    case 'stub': return t('Stub');
    case 'partial': return t('Partially implemented');
    case 'abstract': return t('Abstract');
    default: return '';
  }
}

export function StatusDot({ status }: { status: ImplStatus }): JSX.Element | null {
  if (status === 'none') return <span className="pm-dot pm-dot-none" aria-hidden="true" />;
  return <span className={`pm-dot pm-dot-${status}`} role="img" aria-label={statusText(status)} title={statusText(status)} />;
}

export function GitBadge({ mark }: { mark?: GitMark }): JSX.Element | null {
  if (!mark) return null;
  const label = mark === 'added' ? t('Added') : mark === 'modified' ? t('Modified') : t('Removed');
  return <Icon name={`diff-${mark}`} className={`pm-git pm-git-${mark}`} label={label} />;
}

export function ProgressBar({ progress }: { progress?: { implemented: number; total: number } }): JSX.Element | null {
  if (!progress || progress.total === 0) return null;
  const pct = Math.round((progress.implemented / progress.total) * 100);
  return (
    <div className="pm-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} title={`${progress.implemented}/${progress.total}`}>
      <div className="pm-progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

// FR-C1.7 — draft bar in the Panel header: "Draft: N changes, K conflicts", Apply, Discard all.
import { Icon } from '../icons/Icon';
import { plural, t } from '../l10n';
import { post } from '../vscode-api';

export interface DraftState { count: number; conflicts: number; canApply: boolean }

export function DraftBar({ state }: { state: DraftState }): JSX.Element | null {
  if (state.count === 0) return null;
  return (
    <div className="pm-draftbar" role="status">
      <a className="pm-draftbar-text" href="command:workbench.view.extension.projectMapperChanges" title={t('Open the Changes view')}>
        {state.conflicts > 0 && <Icon name="warning" className="pm-warning" />} {t('Draft: {0}', plural(state.count, 'changes'))}
        {state.conflicts > 0 && <span className="pm-warning">, {plural(state.conflicts, 'conflicts')}</span>}
      </a>
      <span className="pm-spacer" />
      <button type="button" className="pm-button" disabled={!state.canApply} onClick={() => post({ type: 'draft/apply' })} aria-label={t('Apply')} title={state.canApply ? t('Apply') : t('Resolve the conflicts first')}>{t('Apply')}</button>
      <button type="button" className="pm-button pm-secondary" onClick={() => post({ type: 'draft/discardAll' })} aria-label={t('Discard all')} title={t('Discard all')}>{t('Discard all')}</button>
    </div>
  );
}

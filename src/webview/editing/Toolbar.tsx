// FR-C1.1 — floating vertical toolbar at the left edge of the canvas.
import { t } from '../l10n';

export type Tool = 'class' | 'inherit' | null;

export interface ToolbarProps {
  editable: boolean;
  editMode: boolean;
  tool: Tool;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  onToggleEdit(): void;
  onClassTool(): void;
  onMethod(): void;
  onField(): void;
  onInheritTool(): void;
  onDelete(): void;
  onUndo(): void;
  onRedo(): void;
}

function Btn({ label, icon, onClick, active, disabled }: { label: string; icon: string; onClick(): void; active?: boolean; disabled?: boolean }): JSX.Element {
  return (
    <button type="button" className={`pm-tool${active ? ' pm-active' : ''}`} onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}>
      {icon}
    </button>
  );
}

export function Toolbar(p: ToolbarProps): JSX.Element | null {
  if (!p.editable) return null;
  return (
    <div className="pm-toolbar" role="toolbar" aria-orientation="vertical" aria-label={t('Editing tools')}>
      <Btn label={t('Edit mode')} icon="✎" onClick={p.onToggleEdit} active={p.editMode} />
      <Btn label={t('Class (C)')} icon="C" onClick={p.onClassTool} active={p.tool === 'class'} />
      <Btn label={t('Method (M)')} icon="M" onClick={p.onMethod} disabled={!p.hasSelection} />
      <Btn label={t('Field (F)')} icon="F" onClick={p.onField} disabled={!p.hasSelection} />
      <Btn label={t('Inheritance (I)')} icon="I" onClick={p.onInheritTool} active={p.tool === 'inherit'} />
      <Btn label={t('Delete (Delete)')} icon="⌫" onClick={p.onDelete} disabled={!p.hasSelection} />
      <Btn label={t('Undo (Ctrl+Z)')} icon="↶" onClick={p.onUndo} disabled={!p.canUndo} />
      <Btn label={t('Redo (Ctrl+Y)')} icon="↷" onClick={p.onRedo} disabled={!p.canRedo} />
    </div>
  );
}

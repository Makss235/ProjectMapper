// FR-C1.1 — floating vertical toolbar at the left edge of the canvas.
import { useId, useState } from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { t } from '../l10n';
import { getState, setState } from '../vscode-api';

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

function ToolButton({ text, label = text, showText, icon, onClick, active, disabled, flip }: {
  text: string;
  label?: string;
  showText: boolean;
  icon: IconName;
  onClick(): void;
  active?: boolean;
  disabled?: boolean;
  flip?: boolean;
}): JSX.Element {
  return (
    <button type="button" className={`pm-tool${active ? ' pm-active' : ''}`} onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={active}>
      <Icon name={icon} className={flip ? 'pm-icon-flipped' : undefined} />
      {showText && <span className="pm-tool-label">{text}</span>}
    </button>
  );
}

export function Toolbar(p: ToolbarProps): JSX.Element | null {
  const [expanded, setExpanded] = useState(() => getState().toolbarExpanded === true);
  const toolsId = useId();
  if (!p.editable) return null;
  const toggleLabel = expanded ? t('Hide labels') : t('Show labels');
  return (
    <div
      className="pm-toolbar"
      data-expanded={expanded}
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t('Editing tools')}
      onKeyDown={(e) => { if (e.key === 'Enter') e.stopPropagation(); }}
    >
      <button
        type="button"
        className="pm-tool pm-tool-toggle"
        aria-label={toggleLabel}
        title={toggleLabel}
        aria-controls={toolsId}
        aria-expanded={expanded}
        onClick={() => {
          setExpanded(!expanded);
          setState({ toolbarExpanded: !expanded });
        }}
      >
        <Icon name="chevron-right" />
        {expanded && <span className="pm-tool-label">{toggleLabel}</span>}
      </button>
      <div id={toolsId} className="pm-tool-list">
        <div className="pm-tool-group">
          <ToolButton text={t('Edit mode')} showText={expanded} icon="edit" onClick={p.onToggleEdit} active={p.editMode} />
          <ToolButton label={t('Add class (C)')} text={t('Add class')} showText={expanded} icon="class-add" onClick={p.onClassTool} active={p.tool === 'class'} />
          <ToolButton label={t('Add method (M)')} text={t('Add method')} showText={expanded} icon="method-add" onClick={p.onMethod} disabled={!p.hasSelection} />
          <ToolButton label={t('Add field (F)')} text={t('Add field')} showText={expanded} icon="field-add" onClick={p.onField} disabled={!p.hasSelection} />
        </div>
        <div className="pm-tool-group">
          <ToolButton label={t('Inheritance (I)')} text={t('Inheritance')} showText={expanded} icon="type-hierarchy" onClick={p.onInheritTool} active={p.tool === 'inherit'} />
          <ToolButton label={t('Delete (Delete)')} text={t('Delete')} showText={expanded} icon="trash" onClick={p.onDelete} disabled={!p.hasSelection} />
        </div>
        <div className="pm-tool-group">
          <ToolButton label={t('Undo (Ctrl+Z)')} text={t('Undo')} showText={expanded} icon="redo" flip onClick={p.onUndo} disabled={!p.canUndo} />
          <ToolButton label={t('Redo (Ctrl+Y)')} text={t('Redo')} showText={expanded} icon="redo" onClick={p.onRedo} disabled={!p.canRedo} />
        </div>
      </div>
    </div>
  );
}

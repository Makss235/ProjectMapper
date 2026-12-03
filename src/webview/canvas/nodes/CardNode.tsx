// §7.3 PackageNode / ModuleNode: card with name, subtitle, chips (2 columns, max 8), progress bar.
import type { NodeProps } from '@xyflow/react';
import { Icon, kindIcons } from '../../icons/Icon';
import { t } from '../../l10n';
import { useCanvas, type NodeData } from '../context';
import { HiddenHandles } from './handles';
import { GitBadge, ProgressBar, StatusDot } from './parts';

export const MAX_CHIPS = 8;

export function CardNode({ data }: NodeProps & { data: NodeData }): JSX.Element {
  const { node } = data;
  const c = useCanvas();
  const chips = node.chips ?? [];
  const shown = chips.slice(0, MAX_CHIPS);
  const selected = c.selected === node.fqn;
  return (
    <div
      className={`pm-node pm-card pm-card-${node.kind}${node.draft ? ` pm-draft-${node.draft}` : ''}${node.git ? ` pm-gitbg-${node.git}` : ''}${selected ? ' pm-selected' : ''}${c.highlighted === node.fqn ? ' pm-highlight' : ''}`}
      title={node.tooltip}
      onClick={(e) => { e.stopPropagation(); c.onNodeClick(node); }}
      onDoubleClick={(e) => { e.stopPropagation(); c.onNodeDoubleClick(node); }}
      onContextMenu={(e) => c.onContextMenu(e, { kind: 'node', node })}
    >
      <HiddenHandles />
      <div className="pm-card-header">
        <Icon name={node.kind === 'package' ? kindIcons.package : kindIcons.module} className="pm-kind-icon" />
        <span className="pm-card-title">{node.label}</span>
        {node.hasSyntaxError && <Icon name="warning" className="pm-warn" label={t('Syntax error: the last successfully parsed version is shown')} />}
        {node.hasNote && <Icon name="note" className="pm-note-mark" label={t('Has a note')} />}
        <GitBadge mark={node.git} />
      </div>
      {node.subtitle && <div className="pm-card-subtitle">{node.subtitle}</div>}
      {shown.length > 0 && (
        <div className="pm-chips">
          {shown.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`pm-chip${chip.label.length > 16 ? ' pm-chip-wide' : ''}${c.selected === chip.id ? ' pm-selected' : ''}${chip.draft ? ` pm-draft-${chip.draft}` : ''}${chip.git ? ` pm-gitbg-${chip.git}` : ''}`}
              title={chip.label}
              aria-label={chip.label}
              onClick={(e) => { e.stopPropagation(); c.onChipClick(node, chip); }}
            >
              <StatusDot status={chip.status} />
              <span className="pm-chip-label">{chip.label}</span>
              <GitBadge mark={chip.git} />
            </button>
          ))}
          {chips.length > MAX_CHIPS && <span className="pm-chip pm-chip-more">{t('{0} more', chips.length - MAX_CHIPS)}</span>}
        </div>
      )}
      <ProgressBar progress={node.progress} />
    </div>
  );
}

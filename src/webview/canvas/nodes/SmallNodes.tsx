// §7.3 ExternalNode (class of another module / outside the project) and MissingNode.
import type { NodeProps } from '@xyflow/react';
import { t } from '../../l10n';
import { selectionKey, useCanvas, type NodeData } from '../context';
import { HiddenHandles } from './handles';
import { StatusDot } from './parts';

export function ExternalNode({ data }: NodeProps & { data: NodeData }): JSX.Element {
  const { node } = data;
  const c = useCanvas();
  return (
    <div
      className={`pm-node pm-external${node.draft ? ` pm-draft-${node.draft}` : ''}${node.git ? ` pm-gitbg-${node.git}` : ''}${c.selected === selectionKey(node) ? ' pm-selected' : ''}${c.highlighted === node.fqn ? ' pm-highlight' : ''}${node.navigable ? ' pm-clickable' : ''}`}
      title={node.tooltip ?? node.fqn ?? node.label}
      onClick={(e) => { e.stopPropagation(); c.onNodeClick(node); }}
      onDoubleClick={(e) => { e.stopPropagation(); c.onNodeDoubleClick(node); }}
      onContextMenu={(e) => c.onContextMenu(e, { kind: 'node', node })}
    >
      <HiddenHandles connectable={node.fqn !== undefined} />
      {node.stereotype && <div className="pm-stereotype">«{node.stereotype}»</div>}
      <div className="pm-external-name">{node.fqn !== undefined && <StatusDot status={node.status} />}<span>{node.label}</span></div>
      {node.subtitle && <div className="pm-external-module">{node.subtitle}</div>}
    </div>
  );
}

export function MissingNode({ data }: NodeProps & { data: NodeData }): JSX.Element {
  const { node } = data;
  const c = useCanvas();
  return (
    <div
      className={`pm-node pm-missing${c.selected === selectionKey(node) ? ' pm-selected' : ''}`}
      title={node.subtitle}
      onClick={(e) => { e.stopPropagation(); c.onNodeClick(node); }}
      onContextMenu={(e) => c.onContextMenu(e, { kind: 'node', node })}
    >
      <HiddenHandles />
      <div className="pm-missing-name">{node.label}</div>
      <div className="pm-missing-note">{t('not in code')}</div>
    </div>
  );
}

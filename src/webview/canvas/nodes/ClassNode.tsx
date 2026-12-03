// §7.3 ClassNode / ModuleFunctionsNode: UML block — header (stereotype, name, status, progress,
// "extends X"), fields section, methods section; collapsed above 12 rows (except on class level).
import type { NodeProps } from '@xyflow/react';
import { useState } from 'react';
import type { MemberRow } from '../../../shared/diagram-model';
import { Icon, kindIcons } from '../../icons/Icon';
import { t } from '../../l10n';
import { selectionKey, useCanvas, type NodeData } from '../context';
import { HiddenHandles } from './handles';
import { GitBadge, StatusDot } from './parts';

export const COLLAPSE_ROWS = 12;
const COLLAPSED_FIELDS = 4;

function Row({ row, nodeId }: { row: MemberRow; nodeId: string }): JSX.Element {
  const c = useCanvas();
  const cls = ['pm-row'];
  if (row.isStatic) cls.push('pm-static');
  if (row.isAbstract) cls.push('pm-abstract');
  if (c.selected === row.id) cls.push('pm-selected');
  if (c.highlighted === row.id) cls.push('pm-highlight');
  if (row.draft) cls.push(`pm-draft-${row.draft}`);
  if (row.git) cls.push(`pm-gitbg-${row.git}`);
  return (
    <div
      className={cls.join(' ')}
      data-member={row.id}
      data-node={nodeId}
      role="button"
      tabIndex={-1}
      title={row.text}
      aria-label={row.text}
      onClick={(e) => { e.stopPropagation(); c.onSelect(row.id); }}
      onDoubleClick={(e) => { e.stopPropagation(); c.onMemberDoubleClick(row.id); }}
    >
      <StatusDot status={row.status} />
      <span className="pm-vis">{row.visibility}</span>
      <span className={`pm-row-text${row.typeInferred ? ' pm-inferred' : ''}`}>{row.text}</span>
      {row.draft === 'changed' && <span className="pm-draft-dot" title={t('Changed in the draft')}>●</span>}
      {row.draft === 'conflict' && <Icon name="warning" className="pm-draft-conflict" label={t('Conflict with the code')} />}
      {row.hasNote && <Icon name="note" className="pm-note-mark" label={t('Has a note')} />}
      <GitBadge mark={row.git} />
    </div>
  );
}

export function ClassNode({ data }: NodeProps & { data: NodeData }): JSX.Element {
  const { node } = data;
  const c = useCanvas();
  const [expanded, setExpanded] = useState(false);
  const members = node.members ?? [];
  const collapsible = c.level !== 'class' && members.length > COLLAPSE_ROWS && !expanded;
  // Collapsed: at most 12 rows, fields limited so that methods stay visible.
  const allFields = members.filter((m) => m.section === 'field');
  const allMethods = members.filter((m) => m.section === 'method');
  const fieldQuota = collapsible ? Math.min(allFields.length, Math.max(COLLAPSED_FIELDS, COLLAPSE_ROWS - allMethods.length)) : allFields.length;
  const fields = allFields.slice(0, fieldQuota);
  const methods = collapsible ? allMethods.slice(0, COLLAPSE_ROWS - fields.length) : allMethods;
  const hidden = members.length - fields.length - methods.length;
  const abstract = node.stereotype === 'abstract' || node.kind === 'interface';
  const isFunctions = node.kind === 'module-functions';
  return (
    <div
      className={`pm-node pm-class pm-class-${node.kind}${c.selected === selectionKey(node) ? ' pm-selected' : ''}${c.highlighted === node.fqn ? ' pm-highlight' : ''}${node.draft ? ` pm-draft-${node.draft}` : ''}${node.git ? ` pm-gitbg-${node.git}` : ''}`}
      title={node.tooltip}
      onContextMenu={(e) => {
        const memberEl = (e.target as HTMLElement).closest<HTMLElement>('[data-member]');
        const fqn = memberEl?.dataset.member;
        c.onContextMenu(e, fqn ? { kind: 'member', node, fqn } : { kind: 'node', node });
      }}
    >
      <HiddenHandles connectable={!isFunctions} />
      <div
        className="pm-class-header"
        onClick={(e) => { e.stopPropagation(); c.onNodeClick(node); }}
        onDoubleClick={(e) => { e.stopPropagation(); c.onNodeDoubleClick(node); }}
      >
        {node.stereotype && <div className="pm-stereotype">«{node.stereotype}»</div>}
        <div className="pm-class-title-row">
          <Icon name={isFunctions ? kindIcons.function : node.kind === 'interface' ? kindIcons.interface : kindIcons.class} className="pm-kind-icon" />
          <span className={`pm-class-name${abstract ? ' pm-italic' : ''}`}>{node.label}</span>
          {node.hasNote && <Icon name="note" className="pm-note-mark" label={t('Has a note')} />}
          <GitBadge mark={node.git} />
          {node.draft === 'changed' && <span className="pm-draft-dot" title={t('Changed in the draft')}>●</span>}
          {node.draft === 'conflict' && <Icon name="warning" className="pm-draft-conflict" label={t('Conflict with the code')} />}
          <span className="pm-spacer" />
          {node.status !== 'none' && <StatusDot status={node.status} />}
          {node.progress && node.progress.total > 0 && <span className="pm-count">{node.progress.implemented}/{node.progress.total}</span>}
        </div>
        {node.externalBases && node.externalBases.length > 0 && <div className="pm-extends">{t('extends {0}', node.externalBases.join(', '))}</div>}
      </div>
      {!isFunctions && <div className="pm-section">{fields.map((r) => <Row key={r.id} row={r} nodeId={node.id} />)}</div>}
      <div className="pm-section">{methods.map((r) => <Row key={r.id} row={r} nodeId={node.id} />)}</div>
      {hidden > 0 && (
        <button type="button" className="pm-more" onClick={(e) => { e.stopPropagation(); setExpanded(true); }} aria-label={t('{0} more', hidden)} title={t('{0} more', hidden)}>
          {t('{0} more', hidden)}
        </button>
      )}
      {expanded && members.length > COLLAPSE_ROWS && c.level !== 'class' && (
        <button type="button" className="pm-more" onClick={(e) => { e.stopPropagation(); setExpanded(false); }} aria-label={t('Collapse')} title={t('Collapse')}>
          {t('Collapse')}
        </button>
      )}
    </div>
  );
}

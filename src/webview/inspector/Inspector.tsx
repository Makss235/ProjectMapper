// FR-B2 — inspector: header, status, description, note, properties, members, git, actions.
import type { ReactNode } from 'react';
import type { DiagramModel } from '../../shared/diagram-model';
import type { FQN, Param } from '../../shared/ir';
import type { ElementDetails } from '../../shared/protocol';
import { GitBadge, ProgressBar, StatusDot } from '../canvas/nodes/parts';
import { t } from '../l10n';
import { NoteEditor } from './NoteEditor';

export interface InspectorActions {
  onOpenCode(fqn: FQN): void;
  onSelectMember(fqn: FQN): void;
  onShowElement(fqn: FQN): void;
  onSaveNote(fqn: FQN, text: string): void;
}

function statusLabel(d: ElementDetails): string {
  switch (d.status) {
    case 'implemented': return t('Implemented');
    case 'stub': return t('Stub');
    case 'abstract': return t('Abstract');
    case 'partial': return d.progress ? t('Partially: {0} of {1}', d.progress.implemented, d.progress.total) : t('Partially implemented');
    default: return '';
  }
}

function Block({ title, children }: { title?: string; children: ReactNode }): JSX.Element {
  return (
    <section className="pm-insp-block">
      {title && <h3 className="pm-insp-title">{title}</h3>}
      {children}
    </section>
  );
}

function paramKind(p: Param): string {
  switch (p.kind) {
    case 'positional-only': return t('positional-only');
    case 'keyword-only': return t('keyword-only');
    case 'varargs': return '*args';
    case 'kwargs': return '**kwargs';
    default: return t('positional');
  }
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function short(fqn: FQN): string {
  return fqn.slice(fqn.lastIndexOf('.') + 1);
}

export function Inspector({ details, model, actions, readOnly = false }: { details: ElementDetails | null; model: DiagramModel | null; actions: InspectorActions; readOnly?: boolean }): JSX.Element {
  if (!details) {
    if (model && (model.level === 'custom' || model.level === 'selection')) {
      const missing = model.nodes.filter((n) => n.kind === 'missing').length;
      return (
        <div className="pm-inspector-body">
          <Block><div className="pm-insp-name">{model.title}</div></Block>
          <Block>
            <div>{t('Elements: {0}', model.nodes.length)}</div>
            {missing > 0 && <div className="pm-muted">{t('Not in code: {0}', missing)}</div>}
          </Block>
        </div>
      );
    }
    return <div className="pm-inspector-body pm-muted">{t('Select an element on the diagram.')}</div>;
  }
  const d = details;
  const isCallable = d.kind === 'method' || d.kind === 'function';
  return (
    <div className="pm-inspector-body">
      <Block>
        <div className="pm-insp-header">
          <span className="pm-insp-name">{d.name}</span>
          {d.git && <GitBadge mark={d.git.mark} />}
          {d.draft && <span className={`pm-draft-badge pm-draft-${d.draft}`}>{d.draft}</span>}
        </div>
        <div className="pm-insp-sub">{d.location.file ? `${fileName(d.location.file)} · ${d.kindLabel}` : d.kindLabel}</div>
      </Block>
      {d.status !== 'none' && (
        <Block>
          <div className="pm-insp-status"><StatusDot status={d.status} /> {statusLabel(d)}</div>
          <ProgressBar progress={d.progress} />
        </Block>
      )}
      {d.description !== undefined && (
        <Block title={t('Description')}>
          <pre className="pm-insp-desc">{d.description}</pre>
          <div className="pm-insp-source">{d.descriptionSource === 'comment' ? t('comment') : t('docstring')}</div>
        </Block>
      )}
      {!readOnly && (
        <Block title={t('Note')}>
          <NoteEditor fqn={d.fqn} note={d.note} onSave={(text) => actions.onSaveNote(d.fqn, text)} />
        </Block>
      )}
      <Block title={t('Properties')}>
        <dl className="pm-props">
          {d.signature && <><dt>{isCallable ? t('Signature') : t('Declaration')}</dt><dd><code>{d.signature}</code></dd></>}
          {d.type !== undefined && <><dt>{t('Type')}</dt><dd><code>{d.type}</code>{d.typeInferred && <span className="pm-muted"> ({t('inferred')})</span>}</dd></>}
          {d.defaultValue !== undefined && <><dt>{t('Default')}</dt><dd><code>{d.defaultValue}</code></dd></>}
          {d.fieldScope && <><dt>{t('Level')}</dt><dd>{d.fieldScope === 'class' ? t('class') : t('instance')}</dd></>}
          {d.returnType !== undefined && <><dt>{t('Returns')}</dt><dd><code>{d.returnType}</code></dd></>}
          {d.modifiers.length > 0 && <><dt>{t('Modifiers')}</dt><dd>{d.modifiers.map((m) => <span key={m} className="pm-badge">{m}</span>)}</dd></>}
          {d.decorators.length > 0 && <><dt>{t('Decorators')}</dt><dd>{d.decorators.map((x) => <code key={x} className="pm-deco">@{x}</code>)}</dd></>}
          {d.kind !== 'module' && d.kind !== 'package' && <><dt>{t('Visibility')}</dt><dd>{d.visibility === 'public' ? t('public') : d.visibility === 'protected' ? t('protected') : t('private')}</dd></>}
          {d.bases && <><dt>{t('Bases')}</dt><dd>{d.bases.map((b) => (b.fqn ? <button key={b.label} type="button" className="pm-link" onClick={() => b.fqn && actions.onShowElement(b.fqn)} aria-label={b.label} title={b.fqn}>{b.label}</button> : <span key={b.label} className="pm-muted">{b.label} </span>))}</dd></>}
          {d.subclasses && <><dt>{t('Subclasses')}</dt><dd>{d.subclasses.map((s) => <button key={s} type="button" className="pm-link" onClick={() => actions.onShowElement(s)} aria-label={d.relatedLabels?.[s] ?? s} title={d.relatedLabels?.[s] ?? s}>{d.relatedLabels?.[s] ?? short(s)}</button>)}</dd></>}
          {d.imports && <><dt>{t('Imports')}</dt><dd>{d.imports.map((s) => <button key={s} type="button" className="pm-link" onClick={() => actions.onShowElement(s)} aria-label={d.relatedLabels?.[s] ?? s} title={d.relatedLabels?.[s] ?? s}>{d.relatedLabels?.[s] ?? s}</button>)}</dd></>}
          {d.importedBy && <><dt>{t('Imported by')}</dt><dd>{d.importedBy.map((s) => <button key={s} type="button" className="pm-link" onClick={() => actions.onShowElement(s)} aria-label={d.relatedLabels?.[s] ?? s} title={d.relatedLabels?.[s] ?? s}>{d.relatedLabels?.[s] ?? s}</button>)}</dd></>}
          {d.location.file && <><dt>{t('File')}</dt><dd><code>{d.location.file}{d.location.line > 0 ? `:${d.location.line}` : ''}</code></dd></>}
        </dl>
        {isCallable && d.params && d.params.length > 0 && (
          <table className="pm-params">
            <thead><tr><th>{t('Parameter')}</th><th>{t('Type')}</th><th>{t('Default')}</th><th>{t('Kind')}</th></tr></thead>
            <tbody>{d.params.map((p) => <tr key={p.name}><td><code>{p.name}</code></td><td><code>{p.type ?? ''}</code></td><td><code>{p.default ?? ''}</code></td><td>{paramKind(p)}</td></tr>)}</tbody>
          </table>
        )}
      </Block>
      {d.members && d.members.length > 0 && (
        <Block title={t('Members')}>
          <ul className="pm-insp-members">
            {d.members.map((m) => (
              <li key={m.fqn}>
                <button type="button" className="pm-link pm-member-link" onClick={() => actions.onSelectMember(m.fqn)} title={m.label} aria-label={m.label}>
                  <StatusDot status={m.status} /> <span>{m.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {d.git && (
        <Block title={t('Git')}>
          <div>{d.git.mark === 'added' ? t('Added') : d.git.mark === 'removed' ? t('Removed') : t('Modified: {0}', (d.git.what ?? []).map((w) => (w === 'signature' ? t('signature') : t('body'))).join(', '))}</div>
          {d.git.removedChildren && d.git.removedChildren.length > 0 && <div className="pm-muted">{t('Removed since the last commit: {0}', d.git.removedChildren.join(', '))}</div>}
        </Block>
      )}
      <Block>
        <div className="pm-insp-actions">
          {d.location.file && <button type="button" className="pm-button" onClick={() => actions.onOpenCode(d.fqn)} aria-label={readOnly ? t('Open file diff') : t('Open code')} title={readOnly ? t('Open file diff') : t('Open code')}>{readOnly ? t('Open file diff') : t('Open code')}</button>}
        </div>
      </Block>
    </div>
  );
}

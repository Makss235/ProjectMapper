// FR-D2 — note block of the inspector: rendered Markdown, «Edit» → textarea; Ctrl+Enter or blur
// saves, Esc cancels; an empty note deletes it.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FQN } from '../../shared/ir';
import { t } from '../l10n';
import { renderMarkdown } from './markdown';

export function NoteEditor({ fqn, note, onSave }: { fqn: FQN; note: string | undefined; onSave(text: string): void }): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note ?? '');
  const area = useRef<HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    setEditing(false);
    setText(note ?? '');
  }, [fqn, note]);
  useEffect(() => {
    if (editing) area.current?.focus();
  }, [editing]);
  const html = useMemo(() => (note ? renderMarkdown(note) : ''), [note]);

  const save = (): void => {
    setEditing(false);
    if (text !== (note ?? '')) onSave(text);
  };

  if (editing) {
    return (
      <div className="pm-note-edit">
        <textarea
          ref={area}
          className="pm-input pm-note-area"
          rows={6}
          value={text}
          aria-label={t('Note (Markdown)')}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (cancelled.current) cancelled.current = false;
            else save();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
            if (e.key === 'Escape') { e.preventDefault(); cancelled.current = true; setText(note ?? ''); setEditing(false); }
          }}
        />
        <div className="pm-muted pm-note-hint">{t('Ctrl+Enter — save, Esc — cancel. An empty note is deleted.')}</div>
      </div>
    );
  }
  return (
    <div className="pm-note">
      {/* Sanitized with DOMPurify (renderMarkdown). */}
      {note ? <div className="pm-note-md" dangerouslySetInnerHTML={{ __html: html }} /> : <div className="pm-muted">{t('No note yet.')}</div>}
      <button type="button" className="pm-link" onClick={() => setEditing(true)} aria-label={note ? t('Edit note') : t('Add note')} title={note ? t('Edit note') : t('Add note')}>
        {note ? t('Edit note') : t('Add note')}
      </button>
    </div>
  );
}

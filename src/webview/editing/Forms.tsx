// FR-C1.2 — forms: method (name, parameters, return type, kind, async, description), field (name,
// type), class (name, description), rename. Errors from `draft/validation` are shown in the form.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ValidationResult } from '../../shared/draft';
import { Icon } from '../icons/Icon';
import { t } from '../l10n';

export type MethodKind = 'instance' | 'static' | 'class';

export interface MethodValues { name: string; params: string; returns: string; kind: MethodKind; async: boolean; description: string }
export interface FieldValues { name: string; type: string }
export interface ClassValues { name: string; description: string }

export type FormSpec =
  | { kind: 'method'; title: string; initial: MethodValues; signatureOnly?: boolean; submit(v: MethodValues): Promise<ValidationResult> }
  | { kind: 'field'; title: string; initial: FieldValues; typeOnly?: boolean; submit(v: FieldValues): Promise<ValidationResult> }
  | { kind: 'class'; title: string; initial: ClassValues; submit(v: ClassValues): Promise<ValidationResult> }
  | { kind: 'name'; title: string; initial: string; submit(v: string): Promise<ValidationResult> };

function Field({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <label className="pm-form-row">
      <span className="pm-form-label">{label}</span>
      {children}
    </label>
  );
}

export function FormDialog({ spec, onClose }: { spec: FormSpec; onClose(): void }): JSX.Element {
  const [values, setValues] = useState<unknown>(spec.initial);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    first.current?.select();
  }, []);

  const submit = async (): Promise<void> => {
    setBusy(true);
    try {
      const r = await (spec.submit as (v: unknown) => Promise<ValidationResult>)(values);
      if (r.errors.length === 0) onClose();
      else setResult(r);
    } finally {
      setBusy(false);
    }
  };
  const set = (patch: Record<string, unknown>): void => setValues((v: unknown) => ({ ...(v as object), ...patch }));
  const v = values as Record<string, string | boolean>;

  return (
    <div className="pm-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form
        className="pm-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={spec.title}
        onSubmit={(e) => { e.preventDefault(); void submit(); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit();
        }}
      >
        <h2 className="pm-dialog-title">{spec.title}</h2>
        {spec.kind === 'name' && (
          <Field label={t('Name')}><input ref={first} className="pm-input" value={values as string} onChange={(e) => setValues(e.target.value)} aria-label={t('Name')} /></Field>
        )}
        {spec.kind === 'class' && (
          <>
            <Field label={t('Name')}><input ref={first} className="pm-input" value={v.name as string} onChange={(e) => set({ name: e.target.value })} aria-label={t('Name')} /></Field>
            <Field label={t('Description')}><textarea className="pm-input" rows={3} value={v.description as string} onChange={(e) => set({ description: e.target.value })} aria-label={t('Description')} /></Field>
          </>
        )}
        {spec.kind === 'field' && (
          <>
            {!spec.typeOnly && <Field label={t('Name')}><input ref={first} className="pm-input" value={v.name as string} onChange={(e) => set({ name: e.target.value })} aria-label={t('Name')} /></Field>}
            <Field label={t('Type')}><input ref={spec.typeOnly ? first : undefined} className="pm-input pm-mono" value={v.type as string} placeholder="int" onChange={(e) => set({ type: e.target.value })} aria-label={t('Type')} /></Field>
          </>
        )}
        {spec.kind === 'method' && (
          <>
            {!spec.signatureOnly && <Field label={t('Name')}><input ref={first} className="pm-input" value={v.name as string} onChange={(e) => set({ name: e.target.value })} aria-label={t('Name')} /></Field>}
            <Field label={t('Parameters')}><input ref={spec.signatureOnly ? first : undefined} className="pm-input pm-mono" value={v.params as string} placeholder="a: int, b=0" onChange={(e) => set({ params: e.target.value })} aria-label={t('Parameters')} /></Field>
            <Field label={t('Return type')}><input className="pm-input pm-mono" value={v.returns as string} placeholder="None" onChange={(e) => set({ returns: e.target.value })} aria-label={t('Return type')} /></Field>
            {!spec.signatureOnly && (
              <>
                <Field label={t('Kind')}>
                  <span className="pm-select-wrap">
                    <select className="pm-input" value={v.kind as string} onChange={(e) => set({ kind: e.target.value })} aria-label={t('Kind')}>
                      <option value="instance">{t('instance method')}</option>
                      <option value="static">{t('static method')}</option>
                      <option value="class">{t('class method')}</option>
                    </select>
                    <Icon name="chevron-down" />
                  </span>
                </Field>
                <label className="pm-form-check"><input type="checkbox" checked={v.async as boolean} onChange={(e) => set({ async: e.target.checked })} /> async</label>
                <Field label={t('Description')}><textarea className="pm-input" rows={2} value={v.description as string} onChange={(e) => set({ description: e.target.value })} aria-label={t('Description')} /></Field>
              </>
            )}
          </>
        )}
        {result && result.errors.length > 0 && <ul className="pm-form-errors" role="alert">{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {result && result.warnings.length > 0 && <ul className="pm-form-warnings">{result.warnings.map((e) => <li key={e}>{e}</li>)}</ul>}
        <div className="pm-dialog-actions">
          <button type="button" className="pm-button pm-secondary" onClick={onClose} aria-label={t('Cancel')} title={t('Cancel')}>{t('Cancel')}</button>
          <button type="submit" className="pm-button" disabled={busy} aria-label={t('Add to draft')} title={t('Add to draft')}>{t('Add to draft')}</button>
        </div>
      </form>
    </div>
  );
}

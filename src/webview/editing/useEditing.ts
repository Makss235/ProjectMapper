// FR-C1 — edit mode state and actions: tools, forms, draft operations with validation round-trip.
import { useCallback, useRef, useState } from 'react';
import type { DiagramModel, DiagramNode, MemberRow } from '../../shared/diagram-model';
import type { DraftOp, ValidationResult } from '../../shared/draft';
import type { FQN } from '../../shared/ir';
import { parseParamsText } from '../../shared/params-text';
import { t } from '../l10n';
import { post } from '../vscode-api';
import type { FormSpec, MethodValues } from './Forms';
import type { Tool } from './Toolbar';

let seq = 0;
export function newOpId(): string {
  seq++;
  return `op-${Date.now().toString(36)}-${seq}`;
}

const pending = new Map<string, (r: ValidationResult) => void>();

/** Resolves a `draft/validation` reply (called by the App's message handler). */
export function resolveValidation(requestId: string, result: ValidationResult): void {
  pending.get(requestId)?.(result);
  pending.delete(requestId);
}

export function submitOp(op: DraftOp): Promise<ValidationResult> {
  const requestId = op.id;
  return new Promise((resolve) => {
    pending.set(requestId, resolve);
    post({ type: 'draft/add', requestId, op });
  });
}

export interface SelectionInfo {
  node?: DiagramNode;
  member?: MemberRow;
  fqn: FQN;
}

/** What is selected: a class / module node or a member row of a node. */
export function selectionInfo(model: DiagramModel | null, fqn: FQN | null): SelectionInfo | undefined {
  if (!model || !fqn) return undefined;
  for (const n of model.nodes) {
    if (n.fqn === fqn && n.kind !== 'module-functions') return { node: n, fqn };
    const m = n.members?.find((r) => r.id === fqn);
    if (m) return { node: n, member: m, fqn };
  }
  return undefined;
}

const isClassNode = (n: DiagramNode | undefined): n is DiagramNode => !!n && (n.kind === 'class' || n.kind === 'interface' || (n.kind === 'external' && n.fqn !== undefined));

function memberName(fqn: FQN): string {
  return fqn.slice(fqn.lastIndexOf('.') + 1);
}

function emptyMethod(): MethodValues {
  return { name: '', params: '', returns: '', kind: 'instance', async: false, description: '' };
}

/** "name(a, b: int) → R" → parameters text and return type for the signature form. */
function splitSignature(text: string): { params: string; returns: string } {
  const open = text.indexOf('(');
  const close = text.lastIndexOf(')');
  const arrow = text.lastIndexOf(' → ');
  return { params: open >= 0 && close > open ? text.slice(open + 1, close) : '', returns: arrow > close ? text.slice(arrow + 3) : '' };
}

export interface Editing {
  editMode: boolean;
  tool: Tool;
  form: FormSpec | null;
  message: { text: string; error: boolean } | null;
  setEditMode(on: boolean): void;
  setTool(tool: Tool): void;
  closeForm(): void;
  openForm(spec: FormSpec): void;
  clearMessage(): void;
  addClass(): void;
  addMethod(owner?: FQN): void;
  addField(owner?: FQN): void;
  editMember(fqn: FQN): void;
  rename(fqn: FQN): void;
  remove(fqn: FQN): void;
  removeBase(cls: FQN, base: FQN): void;
  inheritClick(fqn: FQN): boolean;
  connect(cls: FQN, base: FQN): void;
}

export function useEditing(model: DiagramModel | null, selected: FQN | null): Editing {
  const [editMode, setEditModeState] = useState(false);
  const [tool, setToolState] = useState<Tool>(null);
  const [form, setForm] = useState<FormSpec | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const inheritFrom = useRef<FQN | null>(null);
  const modelRef = useRef(model);
  modelRef.current = model;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  const report = useCallback((r: ValidationResult): ValidationResult => {
    if (r.errors.length > 0) setMessage({ text: r.errors.join(' '), error: true });
    else if (r.warnings.length > 0) setMessage({ text: r.warnings.join(' '), error: false });
    return r;
  }, []);

  /** Forms show their own errors; warnings of accepted operations go to the banner. */
  const formResult = useCallback((r: ValidationResult): ValidationResult => {
    if (r.errors.length === 0 && r.warnings.length > 0) setMessage({ text: r.warnings.join(' '), error: false });
    return r;
  }, []);

  const run = useCallback((op: DraftOp): void => {
    void submitOp(op).then(report);
  }, [report]);

  const setEditMode = useCallback((on: boolean) => {
    setEditModeState(on);
    if (!on) {
      setToolState(null);
      inheritFrom.current = null;
    }
  }, []);

  const setTool = useCallback((next: Tool) => {
    setEditModeState(true);
    inheritFrom.current = null;
    setToolState((cur) => (cur === next ? null : next));
  }, []);

  const ownerClass = (owner?: FQN): FQN | undefined => {
    if (owner) return owner;
    const info = selectionInfo(modelRef.current, selectedRef.current);
    if (isClassNode(info?.node) && !info?.member) return info.node.fqn;
    if (info?.member && isClassNode(info.node)) return info.node.fqn;
    return undefined;
  };

  const addClass = useCallback(() => {
    const m = modelRef.current;
    if (!m) return;
    const module = m.scope.kind === 'module' ? m.scope.fqn : m.scope.kind === 'class' ? (m.nodes[0]?.subtitle ?? '') : '';
    setEditModeState(true);
    setToolState(null);
    setForm({
      kind: 'class', title: t('New class'), initial: { name: '', description: '' },
      submit: (v) => submitOp({ op: 'addClass', id: newOpId(), module, name: v.name.trim(), bases: [], ...(v.description.trim() ? { description: v.description.trim() } : {}) }).then(formResult),
    });
  }, [report]);

  const addMethod = useCallback((owner?: FQN) => {
    const cls = ownerClass(owner);
    if (!cls) {
      setMessage({ text: t('Select a class first'), error: true });
      return;
    }
    setEditModeState(true);
    setForm({
      kind: 'method', title: t('New method of {0}', memberName(cls)), initial: emptyMethod(),
      submit: (v) => submitOp({
        op: 'addMethod', id: newOpId(), owner: cls, name: v.name.trim(), params: parseParamsText(v.params), kind: v.kind,
        ...(v.returns.trim() ? { returns: v.returns.trim() } : {}), ...(v.async ? { async: true } : {}), ...(v.description.trim() ? { description: v.description.trim() } : {}),
      }).then(formResult),
    });
  }, [report]);

  const addField = useCallback((owner?: FQN) => {
    const cls = ownerClass(owner);
    if (!cls) {
      setMessage({ text: t('Select a class first'), error: true });
      return;
    }
    setEditModeState(true);
    setForm({
      kind: 'field', title: t('New field of {0}', memberName(cls)), initial: { name: '', type: '' },
      submit: (v) => submitOp({ op: 'addField', id: newOpId(), owner: cls, name: v.name.trim(), ...(v.type.trim() ? { type: v.type.trim() } : {}) }).then(formResult),
    });
  }, [report]);

  const editMember = useCallback((fqn: FQN) => {
    const info = selectionInfo(modelRef.current, fqn);
    const row = info?.member;
    if (!row) return;
    if (row.section === 'method') {
      const sig = splitSignature(row.text);
      setForm({
        kind: 'method', signatureOnly: true, title: t('Signature of {0}', memberName(fqn)), initial: { ...emptyMethod(), name: memberName(fqn), params: sig.params, returns: sig.returns },
        submit: (v) => submitOp({ op: 'changeSignature', id: newOpId(), target: fqn, params: parseParamsText(v.params), ...(v.returns.trim() ? { returns: v.returns.trim() } : {}) }).then(formResult),
      });
    } else {
      const colon = row.text.indexOf(': ');
      setForm({
        kind: 'field', typeOnly: true, title: t('Type of {0}', memberName(fqn)), initial: { name: memberName(fqn), type: colon >= 0 ? row.text.slice(colon + 2) : '' },
        submit: (v) => submitOp({ op: 'changeFieldType', id: newOpId(), target: fqn, type: v.type.trim() }).then(formResult),
      });
    }
  }, [report]);

  const rename = useCallback((fqn: FQN) => {
    setEditModeState(true);
    setForm({
      kind: 'name', title: t('Rename {0}', memberName(fqn)), initial: memberName(fqn),
      submit: (v) => submitOp({ op: 'rename', id: newOpId(), target: fqn, newName: v.trim() }).then(formResult),
    });
  }, [report]);

  const remove = useCallback((fqn: FQN) => {
    setEditModeState(true);
    run({ op: 'delete', id: newOpId(), target: fqn });
  }, [run]);
  const removeBase = useCallback((cls: FQN, base: FQN) => run({ op: 'removeBase', id: newOpId(), cls, base }), [run]);
  const connect = useCallback((cls: FQN, base: FQN) => {
    if (cls !== base) run({ op: 'addBase', id: newOpId(), cls, base });
  }, [run]);

  /** Inheritance tool: first click — the subclass, second — the base. Returns true if handled. */
  const inheritClick = useCallback((fqn: FQN): boolean => {
    if (tool !== 'inherit') return false;
    if (!inheritFrom.current) {
      inheritFrom.current = fqn;
      setMessage({ text: t('Now click the base class'), error: false });
      return true;
    }
    const cls = inheritFrom.current;
    inheritFrom.current = null;
    setToolState(null);
    setMessage(null);
    connect(cls, fqn);
    return true;
  }, [tool, connect]);

  return {
    editMode, tool, form, message,
    setEditMode, setTool,
    closeForm: () => setForm(null),
    openForm: (spec) => setForm(spec),
    clearMessage: () => setMessage(null),
    addClass, addMethod, addField, editMember, rename, remove, removeBase, inheritClick, connect,
  };
}

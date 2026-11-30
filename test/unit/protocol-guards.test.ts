// PROTO-02: invalid webview messages are rejected.
import { describe, expect, it } from 'vitest';
import { isDraftOp, parseToExtension } from '../../src/extension/panel/protocol-guards';

describe('parseToExtension', () => {
  it('accepts valid messages', () => {
    expect(parseToExtension({ type: 'ready', panel: 'main' })).toBeDefined();
    expect(parseToExtension({ type: 'navigate', scope: { kind: 'module', fqn: 'a.b' } })).toBeDefined();
    expect(parseToExtension({ type: 'select', fqn: null })).toBeDefined();
    expect(parseToExtension({ type: 'positions/save', scopeKey: 'module:a', positions: { n1: { x: 1, y: 2 } } })).toBeDefined();
    expect(parseToExtension({ type: 'draft/undo' })).toBeDefined();
    expect(parseToExtension({ type: 'log', level: 'error', message: 'boom', stack: 'at x' })).toBeDefined();
    expect(parseToExtension({ type: 'navigate', scope: { kind: 'selection', fqns: ['a.A', 'a.B'] } })).toBeDefined();
  });

  it('rejects unknown types and missing fields', () => {
    expect(parseToExtension(null)).toBeUndefined();
    expect(parseToExtension('ready')).toBeUndefined();
    expect(parseToExtension({ type: 'unknown' })).toBeUndefined();
    expect(parseToExtension({ type: 'ready', panel: 'side' })).toBeUndefined();
    expect(parseToExtension({ type: 'navigate', scope: { kind: 'module' } })).toBeUndefined();
    expect(parseToExtension({ type: 'select' })).toBeUndefined();
    expect(parseToExtension({ type: 'positions/save', scopeKey: 'k', positions: { n: { x: 'a', y: 1 } } })).toBeUndefined();
    expect(parseToExtension({ type: 'positions/save', scopeKey: 'k', positions: { n: { x: Number.NaN, y: 1 } } })).toBeUndefined();
    expect(parseToExtension({ type: 'export/file', requestId: 'r', format: 'gif', dataBase64: '' })).toBeUndefined();
  });

  it('validates draft operations', () => {
    expect(isDraftOp({
      op: 'addMethod', id: '1', owner: 'a.A', name: 'm', params: [{ name: 'x', type: 'int', kind: 'positional' }],
      kind: 'instance',
    })).toBe(true);
    expect(isDraftOp({ op: 'addMethod', id: '1', owner: 'a.A', name: 'm', params: [], kind: 'weird' })).toBe(false);
    expect(isDraftOp({ op: 'addMethod', id: '1', owner: 'a.A', name: 'm', params: [{ name: 'x', kind: 'nope' }], kind: 'instance' })).toBe(false);
    expect(isDraftOp({ op: 'delete', id: '2', target: 'a.A.m', expectBodyHash: 'abc' })).toBe(true);
    expect(isDraftOp({ op: 'drop', id: '3' })).toBe(false);
    expect(parseToExtension({ type: 'draft/add', requestId: 'r1', op: { op: 'addField', id: '4', owner: 'a.A', name: 'f' } })).toBeDefined();
  });
});

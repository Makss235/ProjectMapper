import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hash16, sha1Hex } from '../../src/core/languages/python/hash';

describe('sha1Hex (FR-A1.9)', () => {
  it('matches node:crypto for various inputs', () => {
    const inputs = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'a'.repeat(1000), 'привет 🎄', '\r\n\t'];
    for (const s of inputs) expect(sha1Hex(s)).toBe(createHash('sha1').update(s, 'utf8').digest('hex'));
  });
  it('hash16 is the 16-char prefix', () => {
    expect(hash16('abc')).toBe('a9993e364706816a');
  });
});

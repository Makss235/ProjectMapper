// FR-A1.9 — signature / body hashes. Synchronous SHA-1 without dependencies (core has no `crypto`).
import type { Param } from '../../../shared/ir';

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/** SHA-1 of the UTF-8 encoding of `s`, as 40 hex characters. */
export function sha1Hex(s: string): string {
  const msg = utf8(s);
  const bitLen = msg.length * 8;
  const total = (((msg.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(total - 4, bitLen >>> 0, false);

  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number, k: number;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = temp;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

/** FR-A1.9: 16 hex characters of SHA-1. */
export function hash16(s: string): string {
  return sha1Hex(s).slice(0, 16);
}

export function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function paramText(p: Param): string {
  const prefix = p.kind === 'varargs' ? '*' : p.kind === 'kwargs' ? '**' : '';
  const suffix = p.kind === 'positional-only' ? '/' : p.kind === 'keyword-only' ? '*' : '';
  return `${prefix}${p.name}${suffix}${p.type !== undefined ? `:${p.type}` : ''}${p.default !== undefined ? `=${p.default}` : ''}`;
}

export function functionSignatureHash(decorators: readonly string[], name: string, params: readonly Param[], returnType: string | undefined): string {
  const text = `${decorators.join('\n')}\n${name}(${params.map(paramText).join(',')})->${returnType ?? ''}`;
  return hash16(normalizeWhitespace(text));
}

export function classSignatureHash(decorators: readonly string[], name: string, bases: readonly string[]): string {
  return hash16(normalizeWhitespace(`${decorators.join('\n')}\n${name}(${bases.join(',')})`));
}

export function fieldSignatureHash(name: string, type: string | undefined, defaultValue: string | undefined): string {
  return hash16(normalizeWhitespace(`${name}:${type ?? ''}=${defaultValue ?? ''}`));
}

/** `text` is the body with comments and the docstring already removed. */
export function bodyHash(text: string): string {
  return hash16(normalizeWhitespace(text));
}

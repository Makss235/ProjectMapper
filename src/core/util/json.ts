// STOR-01: deterministic JSON — 2-space indent, object keys sorted (array order kept), "\n" at the end.

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) out[k] = sortKeys(o[k]);
    return out;
  }
  return v;
}

export function stringifyStable(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`;
}

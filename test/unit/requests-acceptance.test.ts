// FR-A1 acceptance on psf/requests (§13.3) and the stage 1 DoD: IR of requests ≤ 2 s.
// The repository is cloned into .cache/requests by the global setup (skipped when offline).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadProject } from './helpers/python';
import { REQUESTS_DIR } from './setup/global-setup';

describe.skipIf(!existsSync(join(REQUESTS_DIR, 'src/requests/sessions.py')))('psf/requests', () => {
  it('scenario: basic structure of requests, within 2 s', async () => {
    const started = performance.now();
    const { index } = await loadProject(REQUESTS_DIR);
    const ms = performance.now() - started;
    const ir = index.ir;
    expect(ir.sourceRoots).toEqual(['src']);
    expect(ir.elements.get('requests.sessions.Session')?.kind).toBe('class');
    const ids = new Set(ir.relations.map((r) => r.id));
    expect(ids).toContain('inheritance:requests.sessions.Session->requests.sessions.SessionRedirectMixin');
    expect(ids).toContain('import:requests.sessions->requests.adapters');
    expect(ids).toContain('inheritance:requests.adapters.HTTPAdapter->requests.adapters.BaseAdapter');
    expect([...ir.elements.values()].filter((e) => e.location.file.startsWith('tests/'))).toEqual([]);
    expect(ir.elements.get('requests.adapters.BaseAdapter.send')?.status).toBe('stub');
    expect(ir.elements.get('requests.sessions.Session')?.description).toMatch(/^A Requests session\./);
    expect(ms).toBeLessThan(2000);
  });
});

// FR-B1.4 — search index.
import { describe, expect, it } from 'vitest';
import { SearchIndex } from '../../src/core/search/search-index';
import { loadSources, pythonAdapter } from './helpers/python';
import { createParseContext } from '../../src/core/languages/python/modules';

const SRC = {
  'requests/__init__.py': '',
  'requests/adapters.py': 'class BaseAdapter:\n    pass\n\nclass HTTPAdapter(BaseAdapter):\n    def send(self, request):\n        """Sends PreparedRequest object. Returns Response object."""\n        return None\n\n    def get_connection_with_tls_context(self):\n        return 1\n',
  'requests/sessions.py': 'class Session:\n    def send(self):\n        return 1\n',
};

describe('SearchIndex', () => {
  it('scenario: search by description', async () => {
    const { index } = await loadSources(SRC);
    const s = new SearchIndex();
    s.rebuild(index.ir);
    expect(s.search('preparedrequest').map((h) => h.fqn)).toContain('requests.adapters.HTTPAdapter.send');
  });

  it('ranks names first, supports prefix, fuzzy, camelCase and snake_case parts', async () => {
    const { index } = await loadSources(SRC);
    const s = new SearchIndex();
    s.rebuild(index.ir);
    expect(s.search('HTTPAdapter')[0]).toMatchObject({ fqn: 'requests.adapters.HTTPAdapter', kind: 'class', label: 'HTTPAdapter', detail: 'requests.adapters' });
    expect(s.search('httpad')[0].fqn).toBe('requests.adapters.HTTPAdapter');
    expect(s.search('adapter').map((h) => h.fqn)).toContain('requests.adapters.HTTPAdapter');
    expect(s.search('tls').map((h) => h.fqn)).toContain('requests.adapters.HTTPAdapter.get_connection_with_tls_context');
    expect(s.search('sesion').map((h) => h.fqn)).toContain('requests.sessions.Session');
    expect(s.search('sessions')[0].label).toBe('sessions.py');
    expect(s.search('   ')).toEqual([]);
  });

  it('searches notes and updates incrementally', async () => {
    const a = await pythonAdapter();
    const ctx = createParseContext(['.']);
    const { index } = await loadSources(SRC);
    const s = new SearchIndex();
    s.rebuild(index.ir, new Map([['requests.sessions.Session', 'Keeps cookies between calls']]));
    expect(s.search('cookies').map((h) => h.fqn)).toEqual(['requests.sessions.Session']);
    const change = index.updateFiles([a.parseFile('requests/sessions.py', 'class Session:\n    def ping(self): pass\n', ctx)], []);
    s.update(index.ir, change);
    expect(s.search('ping').map((h) => h.fqn)).toEqual(['requests.sessions.Session.ping']);
    expect(s.search('send').map((h) => h.fqn)).toEqual(['requests.adapters.HTTPAdapter.send']);
    expect(s.search('cookies')).toHaveLength(1);
  });

  it('limits results to 50', async () => {
    const body = Array.from({ length: 80 }, (_, i) => `def item_${i}():\n    return ${i}\n`).join('');
    const { index } = await loadSources({ 'm.py': body });
    const s = new SearchIndex();
    s.rebuild(index.ir);
    expect(s.search('item')).toHaveLength(50);
  });
});

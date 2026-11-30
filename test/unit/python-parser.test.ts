// FR-A1.1–A1.9 — targeted parser checks (fixtures cover the rest via snapshots).
import { describe, expect, it } from 'vitest';
import { cleandoc } from '../../src/core/languages/python/describe';
import { typeRefsOf } from '../../src/core/languages/python/types';
import { loadSources, pythonAdapter } from './helpers/python';
import { createParseContext } from '../../src/core/languages/python/modules';

const ctx = createParseContext(['.']);

describe('tree-sitter (T-1.1)', () => {
  it('loads the Python grammar and parses a file', async () => {
    const a = await pythonAdapter();
    const f = a.parseFile('m.py', 'class A:\n    def f(self):\n        return 1\n', ctx);
    expect(f.parseOk).toBe(true);
    expect(f.elements.map((e) => e.id)).toEqual(['m', 'm.A', 'm.A.f']);
  });
});

describe('FR-A1.1 elements', () => {
  it('parses all parameter kinds', async () => {
    const a = await pythonAdapter();
    const f = a.parseFile('m.py', 'def f(a, b: int, /, c=1, *args: str, d, e: bool = True, **kw) -> None: ...\n', ctx);
    expect(f.elements[1].params).toEqual([
      { name: 'a', kind: 'positional-only' },
      { name: 'b', type: 'int', kind: 'positional-only' },
      { name: 'c', default: '1', kind: 'positional' },
      { name: 'args', type: 'str', kind: 'varargs' },
      { name: 'd', kind: 'keyword-only' },
      { name: 'e', type: 'bool', default: 'True', kind: 'keyword-only' },
      { name: 'kw', kind: 'kwargs' },
    ]);
    expect(f.elements[1].returnType).toBe('None');
  });

  it('handles a bare * separator', async () => {
    const a = await pythonAdapter();
    const f = a.parseFile('m.py', 'def f(a, *, b): pass\n', ctx);
    expect(f.elements[1].params?.map((p) => p.kind)).toEqual(['positional', 'keyword-only']);
  });

  it('omits self/cls but keeps the first parameter of static methods', async () => {
    const { index } = await loadSources({ 'm.py': 'class A:\n  def f(self, x): pass\n  @classmethod\n  def g(cls, y): pass\n  @staticmethod\n  def h(z): pass\n' });
    expect(index.get('m.A.f')?.params?.map((p) => p.name)).toEqual(['x']);
    expect(index.get('m.A.g')?.params?.map((p) => p.name)).toEqual(['y']);
    expect(index.get('m.A.h')?.params?.map((p) => p.name)).toEqual(['z']);
  });

  it('range includes decorators, nameRange is the identifier', async () => {
    const { index } = await loadSources({ 'm.py': '@dec\nclass A:\n    pass\n' });
    const a = index.get('m.A');
    expect(a?.location.range).toEqual({ startLine: 0, startCol: 0, endLine: 2, endCol: 8 });
    expect(a?.location.nameRange).toEqual({ startLine: 1, startCol: 6, endLine: 1, endCol: 7 });
    expect(a?.decorators).toEqual(['dec']);
  });

  it('classifies visibility', async () => {
    const { index } = await loadSources({ 'm.py': 'class A:\n  def a(self): pass\n  def _b(self): pass\n  def __c(self): pass\n  def __d__(self): pass\n' });
    expect(['a', '_b', '__c', '__d__'].map((n) => index.get(`m.A.${n}`)?.visibility)).toEqual(['public', 'protected', 'private', 'public']);
  });

  it('ignores functions and classes inside functions', async () => {
    const { index } = await loadSources({ 'm.py': 'def f():\n    def g(): pass\n    class C: pass\n    return g\n' });
    expect([...index.ir.elements.keys()]).toEqual(['m', 'm.f']);
  });

  it('walks if/try/with blocks at module level', async () => {
    const { index } = await loadSources({
      'm.py': 'import sys\nif sys.version_info > (3,):\n    class A: pass\nelif False:\n    class B: pass\nelse:\n    def c(): pass\ntry:\n    class D: pass\nexcept Exception:\n    class E: pass\nfinally:\n    class F: pass\nwith open("x"):\n    class G: pass\n',
    });
    expect(index.childrenOf('m').map((e) => e.name)).toEqual(['A', 'B', 'c', 'D', 'E', 'F', 'G']);
  });
});

describe('FR-A1.6 descriptions', () => {
  it('scenario: description from comments', async () => {
    const { index } = await loadSources({ 'm.py': 'x = 1\n# Считает сумму\n# по модулю\ndef f():\n    return 1\n' });
    expect(index.get('m.f')?.description).toBe('Считает сумму\nпо модулю');
    expect(index.get('m.f')?.descriptionSource).toBe('comment');
  });

  it('cleandoc matches inspect.cleandoc', () => {
    expect(cleandoc('  First line.\n\n      Indented.\n    Body.\n  ')).toBe('First line.\n\n  Indented.\nBody.');
    expect(cleandoc('\n    Starts on line two.\n    ')).toBe('Starts on line two.');
  });

  it('reads concatenated and prefixed docstrings, ignores f-strings', async () => {
    const { index } = await loadSources({ 'm.py': 'def a():\n    "one " "two"\n\ndef b():\n    u"""uni"""\n\ndef c():\n    f"""no {1}"""\n' });
    expect(index.get('m.a')?.description).toBe('one two');
    expect(index.get('m.b')?.description).toBe('uni');
    expect(index.get('m.c')?.description).toBeUndefined();
  });
});

describe('FR-A1.4 annotations', () => {
  it('unwraps wrappers with multiplicity', () => {
    expect(typeRefsOf('Optional[A]')).toEqual([{ name: 'A', multiplicity: '0..1' }]);
    expect(typeRefsOf('A | None')).toEqual([{ name: 'A', multiplicity: '0..1' }]);
    expect(typeRefsOf('Union[A, None]')).toEqual([{ name: 'A', multiplicity: '0..1' }]);
    expect(typeRefsOf('list[A]')).toEqual([{ name: 'A', multiplicity: '*' }]);
    expect(typeRefsOf('tuple[A, ...]')).toEqual([{ name: 'A', multiplicity: '*' }]);
    expect(typeRefsOf('dict[str, A]')).toEqual([{ name: 'A', multiplicity: '*' }]);
    expect(typeRefsOf('Mapping[K, list[A]]')).toEqual([{ name: 'A', multiplicity: '*' }]);
    expect(typeRefsOf('"pkg.mod.A"')).toEqual([{ name: 'pkg.mod.A', multiplicity: '1' }]);
    expect(typeRefsOf("Optional['A']")).toEqual([{ name: 'A', multiplicity: '0..1' }]);
    expect(typeRefsOf('typing.Optional[A]')).toEqual([{ name: 'A', multiplicity: '0..1' }]);
    expect(typeRefsOf('ClassVar[A]')).toEqual([{ name: 'A', multiplicity: '1' }]);
    expect(typeRefsOf('int')).toEqual([]);
    expect(typeRefsOf('Callable[[A], B]')).toEqual([]);
    expect(typeRefsOf('Literal["x"]')).toEqual([]);
    expect(typeRefsOf('A | B')).toEqual([{ name: 'A', multiplicity: '1' }, { name: 'B', multiplicity: '1' }]);
  });
});

describe('FR-A1.8 syntax errors', () => {
  it('errors only inside function bodies keep parseOk = true', async () => {
    const a = await pythonAdapter();
    const f = a.parseFile('m.py', 'class A:\n    def m(self):\n        x = (1,\n        return x\n    def n(self):\n        pass\n', ctx);
    expect(f.parseOk).toBe(true);
    expect(f.elements.map((e) => e.id)).toContain('m.A.n');
    expect(f.diagnostics.some((d) => d.severity === 'error')).toBe(true);
  });

  it('errors in a class header set parseOk = false', async () => {
    const a = await pythonAdapter();
    expect(a.parseFile('m.py', 'class A(:\n    def m(self):\n        return 1\n', ctx).parseOk).toBe(false);
  });

  it('errors at module level set parseOk = false', async () => {
    const a = await pythonAdapter();
    expect(a.parseFile('m.py', 'class A:\n    pass\n)\n', ctx).parseOk).toBe(false);
  });
});

describe('FR-A1.9 hashes', () => {
  async function hashes(src: string) {
    const a = await pythonAdapter();
    const el = a.parseFile('m.py', src, ctx).elements.find((e) => e.id === 'm.f');
    return { sig: el?.signatureHash, body: el?.bodyHash };
  }

  it('are 16 hex characters', async () => {
    const h = await hashes('def f(a):\n    return a\n');
    expect(h.sig).toMatch(/^[0-9a-f]{16}$/);
    expect(h.body).toMatch(/^[0-9a-f]{16}$/);
  });

  it('body hash ignores comments, docstring and whitespace', async () => {
    const base = await hashes('def f(a):\n    return a + 1\n');
    const same = await hashes('def f(a):\n    """Doc."""\n    # comment\n    return   a +  1  # trailing\n');
    const crlfTabs = await hashes('def f(a):\r\n\treturn a + 1\r\n');
    const other = await hashes('def f(a):\n    return a + 2\n');
    expect(same.body).toBe(base.body);
    expect(crlfTabs.body).toBe(base.body);
    expect(other.body).not.toBe(base.body);
    expect(other.sig).toBe(base.sig);
  });

  it('signature hash depends on decorators, params and return type', async () => {
    const base = await hashes('def f(a):\n    pass\n');
    expect((await hashes('def f(a, b):\n    pass\n')).sig).not.toBe(base.sig);
    expect((await hashes('def f(a) -> int:\n    pass\n')).sig).not.toBe(base.sig);
    expect((await hashes('@d\ndef f(a):\n    pass\n')).sig).not.toBe(base.sig);
    expect((await hashes('def f( a ):\n    pass\n')).sig).toBe(base.sig);
  });
});

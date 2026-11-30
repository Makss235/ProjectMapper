import { describe, expect, it } from 'vitest';
import { PYTHON_DEFAULT_EXCLUDE, PYTHON_TEST_GLOBS } from '../../src/core/languages/python/defaults';
import { detectSourceRoots, moduleFqnOf, visibilityOf } from '../../src/core/languages/python/modules';
import { createGlobSet, globToRegExp } from '../../src/core/util/glob';

describe('glob', () => {
  it('matches VS Code style patterns', () => {
    expect(globToRegExp('**/*.py').test('a/b/c.py')).toBe(true);
    expect(globToRegExp('**/*.py').test('c.py')).toBe(true);
    expect(globToRegExp('*.py').test('a/c.py')).toBe(false);
    expect(globToRegExp('docs/**').test('docs/a/b.py')).toBe(true);
    expect(globToRegExp('**/*.{py,pyi}').test('x/y.pyi')).toBe(true);
    expect(globToRegExp('**/test_?.py').test('test_a.py')).toBe(true);
  });

  it('default excludes and test patterns', () => {
    const ex = createGlobSet(PYTHON_DEFAULT_EXCLUDE);
    expect(ex.matches('.venv/lib/x.py')).toBe(true);
    expect(ex.matches('pkg/__pycache__/x.py')).toBe(true);
    expect(ex.matches('types.pyi')).toBe(true);
    expect(ex.matches('pkg/env.py')).toBe(false);
    const tests = createGlobSet(PYTHON_TEST_GLOBS);
    for (const p of ['tests/a.py', 'src/pkg/tests/a.py', 'test/x.py', 'pkg/test_a.py', 'pkg/a_test.py', 'conftest.py', 'a/conftest.py']) expect(tests.matches(p)).toBe(true);
    for (const p of ['pkg/testing.py', 'pkg/contest.py', 'latest/x.py']) expect(tests.matches(p)).toBe(false);
  });

  it('a folder pattern excludes its contents (files.exclude style)', () => {
    expect(createGlobSet(['**/.git']).matches('a/.git/hooks/x.py')).toBe(true);
  });
});

describe('FR-A1.2 module FQN', () => {
  it('derives FQNs relative to the nearest source root', () => {
    expect(moduleFqnOf('src/requests/sessions.py', ['src'])).toBe('requests.sessions');
    expect(moduleFqnOf('src/requests/__init__.py', ['src'])).toBe('requests');
    expect(moduleFqnOf('scripts/tool.py', ['src'])).toBe('scripts.tool');
    expect(moduleFqnOf('a/b/c.py', ['.', 'a'])).toBe('b.c');
    expect(moduleFqnOf('__init__.py', ['.'])).toBeUndefined();
    expect(moduleFqnOf('README.md', ['.'])).toBeUndefined();
  });
});

describe('FR-A1.3 source roots', () => {
  it('setting → manifest → src/ with a package → "."', () => {
    expect(detectSourceRoots(['src/pkg/a.py'], { setting: ['lib'], manifest: ['x'] })).toEqual(['lib']);
    expect(detectSourceRoots(['src/pkg/a.py'], { setting: [], manifest: ['x/'] })).toEqual(['x']);
    expect(detectSourceRoots(['src/pkg/a.py', 'setup.py'])).toEqual(['src']);
    expect(detectSourceRoots(['src/a.py', 'pkg/b.py'])).toEqual(['.']);
  });
});

describe('visibility', () => {
  it('dunder is public', () => {
    expect(visibilityOf('__init__')).toBe('public');
    expect(visibilityOf('__x')).toBe('private');
    expect(visibilityOf('_x')).toBe('protected');
  });
});

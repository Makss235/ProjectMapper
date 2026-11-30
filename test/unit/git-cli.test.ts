// FR-B6.2 — git CLI helpers against a temporary repository.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catFileBatch, gitTopLevel, lsTree, revParse } from '../../src/extension/git/git-cli';

let dir: string;
const git = (...args: string[]): string => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pm-git-'));
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 'T');
  mkdirSync(join(dir, 'pkg'));
  writeFileSync(join(dir, 'pkg', 'a.py'), 'class A:\n    pass\n');
  writeFileSync(join(dir, 'pkg', 'ü.py'), '\uFEFFx = "привет"\n');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  git('tag', 'v1');
  writeFileSync(join(dir, 'pkg', 'a.py'), 'class A:\n    def f(self):\n        return 1\n');
  git('commit', '-q', '-am', 'two');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('git cli', () => {
  it('rev-parse, ls-tree and cat-file --batch', async () => {
    expect((await gitTopLevel(join(dir, 'pkg'))).length).toBeGreaterThan(0);
    const v1 = await revParse(dir, 'v1');
    const head = await revParse(dir, 'HEAD');
    expect(v1).toMatch(/^[0-9a-f]{40}$/);
    expect(head).not.toBe(v1);
    const files = await lsTree(dir, v1);
    expect(files.sort()).toEqual(['pkg/a.py', 'pkg/ü.py']);
    const texts = await catFileBatch(dir, v1, [...files, 'pkg/missing.py']);
    expect(texts.get('pkg/a.py')).toBe('class A:\n    pass\n');
    expect(texts.get('pkg/ü.py')).toBe('x = "привет"\n');
    expect(texts.has('pkg/missing.py')).toBe(false);
    expect((await catFileBatch(dir, head, ['pkg/a.py'])).get('pkg/a.py')).toContain('def f');
    await expect(revParse(dir, 'nope')).rejects.toThrow();
  });
});

// Integration: git statuses relative to HEAD and revision comparison (FR-B6).
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

async function api(): Promise<ProjectMapperTestApi> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
  assert.ok(ext);
  const a = await ext.activate();
  for (let i = 0; i < 100 && !a.analysis.git; i++) await new Promise((r) => setTimeout(r, 50));
  await a.indexer()?.whenReady();
  for (let i = 0; i < 200 && !a.analysis.git?.available; i++) await new Promise((r) => setTimeout(r, 50));
  return a;
}

async function waitFor(what: string, cond: () => boolean, ms = 15000): Promise<void> {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

suite('Git', () => {
  test('a new file is marked as added relative to HEAD; HEAD ↔ working copy compare', async function () {
    const a = await api();
    const git = a.analysis.git;
    if (!git?.available) this.skip();
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0].uri, 'src/shop/tmp_git.py');
    try {
      await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode('class Fresh:\n    def go(self):\n        pass\n'));
      await waitFor('git status', () => git.statusOf('shop.tmp_git.Fresh')?.mark === 'added');
      assert.strictEqual(git.statusOf('shop')?.mark, 'modified');
      const shown = a.compare.nextShow();
      await a.compare.compare('HEAD', '');
      const r = await shown;
      assert.ok(r.summary.added >= 2, JSON.stringify(r.summary));
      assert.strictEqual(r.summary.removed, 0);
    } finally {
      await vscode.workspace.fs.delete(uri).then(undefined, () => undefined);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });
});

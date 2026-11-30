// Integration: draft → apply → code, revert (FR-C1, FR-C2 acceptance «Полный цикл»).
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

async function api(): Promise<ProjectMapperTestApi> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
  assert.ok(ext);
  const a = await ext.activate();
  for (let i = 0; i < 100 && !(a.indexer() && a.analysis.draft); i++) await new Promise((r) => setTimeout(r, 50));
  await a.indexer()?.whenReady();
  await a.indexer()?.whenIdle();
  return a;
}

suite('Draft', () => {
  test('scenario: full cycle — a method is generated as a stub; revert restores the file', async () => {
    const a = await api();
    const draft = a.analysis.draft;
    assert.ok(draft);
    const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0].uri, 'src/shop/models.py');
    const original = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    try {
      const r = draft.add({ op: 'addMethod', id: 'it-1', owner: 'shop.models.Order', name: 'retry_later', params: [{ name: 'delay', type: 'float', kind: 'positional' }], returns: 'None', kind: 'instance' });
      assert.deepStrictEqual(r.errors, []);
      assert.strictEqual(draft.count, 1);
      // The file is not changed until the draft is applied.
      assert.strictEqual(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)), original);
      assert.strictEqual(await a.applyDraftForTests(), true);
      const after = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
      assert.ok(after.includes('    def retry_later(self, delay: float) -> None:\n        # TODO: Not implemented\n        pass\n'), after);
      // Other lines are unchanged.
      const removedAdded = after.replace('\n    def retry_later(self, delay: float) -> None:\n        # TODO: Not implemented\n        pass\n', '');
      assert.strictEqual(removedAdded, original);
      assert.strictEqual(draft.count, 0);
      assert.strictEqual(a.indexer()?.index.get('shop.models.Order.retry_later')?.status, 'stub');

      assert.strictEqual(await a.applyDraftForTests(true), true);
      assert.strictEqual(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)), original);
    } finally {
      await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(original));
      draft.manager.discardAll();
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });

  test('scenario: deleting an instance field is refused', async () => {
    const a = await api();
    const r = a.analysis.draft?.add({ op: 'delete', id: 'it-2', target: 'shop.models.Product.base_price' });
    assert.ok(r && r.errors.length === 1);
    assert.strictEqual(a.analysis.draft?.count, 0);
  });
});

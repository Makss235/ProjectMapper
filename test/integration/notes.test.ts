// Integration: notes files (FR-A2 «Заметка создаёт файл с детерминированным форматом»), orphans.
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

async function api(): Promise<ProjectMapperTestApi> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
  assert.ok(ext);
  const a = await ext.activate();
  for (let i = 0; i < 100 && !(a.indexer() && a.analysis.notes); i++) await new Promise((r) => setTimeout(r, 50));
  await a.indexer()?.whenReady();
  await a.analysis.notes?.whenLoaded();
  return a;
}

suite('Notes', () => {
  test('a note creates a deterministic file; orphans are listed; empty text deletes', async () => {
    const a = await api();
    const notes = a.analysis.notes;
    assert.ok(notes);
    const root = vscode.workspace.workspaceFolders![0].uri;
    const dir = vscode.Uri.joinPath(root, '.diagrams');
    try {
      await notes.set('shop.models.Order', 'Order note');
      await notes.set('shop.models.Gone', 'Orphan');
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(dir, 'notes', 'shop.models.json')));
      assert.strictEqual(text, '{\n  "notes": {\n    "shop.models.Gone": "Orphan",\n    "shop.models.Order": "Order note"\n  },\n  "version": 1\n}\n');
      assert.deepStrictEqual(notes.orphans().map((o) => o.fqn), ['shop.models.Gone']);
      assert.ok(a.modulesTree.getChildren().includes('pm:orphans'));
      assert.deepStrictEqual(a.analysis.search.search('Orphan').length, 0, 'orphan notes are not attached to elements');
      assert.ok(a.analysis.search.search('Order note').some((h) => h.fqn === 'shop.models.Order'));
      await notes.rebind('shop.models.Gone', 'shop.models.Product');
      assert.strictEqual(notes.get('shop.models.Product'), 'Orphan');
      await notes.set('shop.models.Order', '');
      await notes.set('shop.models.Product', '');
      const exists = await vscode.workspace.fs.stat(vscode.Uri.joinPath(dir, 'notes', 'shop.models.json')).then(() => true, () => false);
      assert.strictEqual(exists, false);
    } finally {
      await vscode.workspace.fs.delete(dir, { recursive: true, useTrash: false }).then(undefined, () => undefined);
    }
  });
});

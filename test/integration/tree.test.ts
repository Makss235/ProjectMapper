// Integration: «Модули» tree, toggleTests, goToCode (T-2.7, FR-B1.1, FR-B3).
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

async function api(): Promise<ProjectMapperTestApi> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
  assert.ok(ext);
  const a = await ext.activate();
  for (let i = 0; i < 100 && !a.indexer(); i++) await new Promise((r) => setTimeout(r, 50));
  const ix = a.indexer();
  assert.ok(ix);
  await ix.whenReady();
  await ix.whenIdle();
  return a;
}

async function waitFor(what: string, cond: () => boolean, ms = 10000): Promise<void> {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error(`timeout: ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

suite('Modules tree', () => {
  test('hierarchy, order, labels and context values', async () => {
    const { modulesTree: tree } = await api();
    assert.deepStrictEqual(tree.getChildren(), ['shop']);
    assert.deepStrictEqual(tree.getChildren('shop'), ['shop.models', 'shop.services']);
    assert.deepStrictEqual(tree.getChildren('shop.models.Product'), [
      'shop.models.Product.sku', 'shop.models.Product.title', 'shop.models.Product.base_price',
      'shop.models.Product.__init__', 'shop.models.Product.price',
    ]);
    const item = tree.getTreeItem('shop.models');
    assert.strictEqual(item.label, 'models.py');
    assert.strictEqual(item.description, '4/5');
    assert.strictEqual(item.contextValue, 'pm.module');
    assert.strictEqual(item.command?.command, 'projectMapper.openInPanel');
    assert.strictEqual(tree.getTreeItem('shop.models.Priced').contextValue, 'pm.class');
    assert.strictEqual((tree.getTreeItem('shop.models.Order.cancel').iconPath as vscode.ThemeIcon).id, 'symbol-method');
    assert.strictEqual(tree.getParent('shop.models.Product.price'), 'shop.models.Product');
  });

  test('scenario: tests are hidden by default and shown by toggleTests', async () => {
    const a = await api();
    const hasTests = (): boolean => a.modulesTree.getChildren().includes('tests');
    assert.strictEqual(hasTests(), false);
    try {
      await vscode.commands.executeCommand('projectMapper.toggleTests');
      await waitFor('tests appear', () => {
        const ix = a.indexer();
        return !!ix && !!ix.index.get('tests.test_models');
      });
      await a.indexer()?.whenIdle();
      assert.ok(a.modulesTree.getChildren().includes('tests'));
    } finally {
      await vscode.workspace.getConfiguration('projectMapper').update('includeTests', undefined, vscode.ConfigurationTarget.Workspace);
      // VS Code leaves an empty .vscode/settings.json behind: remove it from the fixture.
      const dir = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0].uri, '.vscode');
      const settings = vscode.Uri.joinPath(dir, 'settings.json');
      const text = await vscode.workspace.fs.readFile(settings).then((b) => new TextDecoder().decode(b), () => undefined);
      if (text !== undefined && text.replace(/\s/g, '') === '{}') await vscode.workspace.fs.delete(dir, { recursive: true, useTrash: false });
    }
    await waitFor('tests hidden again', () => !a.indexer()?.index.get('tests.test_models'));
  });

  test('goToCode opens the file at the element name', async () => {
    await api();
    await vscode.commands.executeCommand('projectMapper.goToCode', 'shop.models.Product');
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor);
    assert.ok(editor.document.uri.path.endsWith('/src/shop/models.py'));
    assert.strictEqual(editor.selection.start.line, 14);
    assert.strictEqual(editor.document.getText(editor.selection), 'Product');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });
});

// Integration: Panel navigation from the tree / search / scopes (T-3.7, FR-B1.1 click, FR-B1.4).
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

async function api(): Promise<ProjectMapperTestApi> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
  assert.ok(ext);
  const a = await ext.activate();
  for (let i = 0; i < 100 && !a.indexer(); i++) await new Promise((r) => setTimeout(r, 50));
  await a.indexer()?.whenReady();
  await a.indexer()?.whenIdle();
  return a;
}

suite('Panel', () => {
  test('openInPanel opens the level where an element is visible and selects it', async () => {
    const a = await api();
    const shown = a.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.openInPanel', 'shop.models.Order.cancel');
    const model = await shown;
    assert.strictEqual(model.scopeKey, 'class:shop.models.Order');
    assert.strictEqual(a.panel.current.selected, 'shop.models.Order.cancel');
    assert.ok(model.nodes[0].members?.some((m) => m.id === 'shop.models.Order.cancel' && m.status === 'stub'));
  });

  test('openInPanel with a module and with a scope object', async () => {
    const a = await api();
    let shown = a.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.openInPanel', 'shop.models');
    assert.strictEqual((await shown).scopeKey, 'module:shop.models');
    shown = a.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.openInPanel', { kind: 'package', fqn: 'shop' });
    const pkg = await shown;
    assert.strictEqual(pkg.level, 'package');
    assert.deepStrictEqual(pkg.nodes.map((n) => n.id).sort(), ['shop.models', 'shop.services']);
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('scenario: from code to the diagram (revealInDiagram)', async () => {
    const a = await api();
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    assert.ok(root);
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'src/shop/models.py'));
    const editor = await vscode.window.showTextDocument(doc);
    const line = doc.getText().split('\n').findIndex((l) => l.includes('def cancel'));
    editor.selection = new vscode.Selection(line + 1, 8, line + 1, 8);
    const shown = a.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.revealInDiagram');
    assert.strictEqual((await shown).scopeKey, 'class:shop.models.Order');
    assert.strictEqual(a.panel.current.selected, 'shop.models.Order.cancel');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('openSelection shows the selected classes and edges between them only', async () => {
    const a = await api();
    const shown = a.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.openSelection', 'shop.models.Order', ['shop.models.Order', 'shop.models.Product']);
    const model = await shown;
    assert.strictEqual(model.level, 'selection');
    assert.deepStrictEqual(model.nodes.map((n) => n.id).sort(), ['shop.models.Order', 'shop.models.Product']);
    assert.ok(model.edges.every((e) => ['shop.models.Order', 'shop.models.Product'].includes(e.source) && ['shop.models.Order', 'shop.models.Product'].includes(e.target)));
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });
});

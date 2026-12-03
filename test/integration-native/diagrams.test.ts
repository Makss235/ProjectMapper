import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

suite('C and C++ diagrams', () => {
  test('discovers native files and opens their diagrams and source in VS Code', async () => {
    const extension = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
    assert.ok(extension);
    const api = await extension.activate();
    for (let i = 0; i < 100 && !api.indexer(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
    const ix = api.indexer();
    assert.ok(ix);
    await ix.whenReady();
    await ix.whenIdle();
    const widget = 'include.widget#h.ui.Widget';
    const device = 'include.device#h.Device';
    assert.strictEqual(ix.index.get(device)?.nativeKind, 'struct');
    assert.strictEqual(ix.index.get(widget)?.kind, 'class');
    assert.ok(ix.index.get('src.device#c'));
    assert.ok(ix.index.get('src.widget#cpp'));
    assert.ok(ix.index.ir.relations.some((r) => r.kind === 'association' && r.from === widget && r.to === device));
    const shown = api.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.openInPanel', widget);
    const model = await shown;
    assert.strictEqual(model.editable, false);
    assert.ok(model.nodes.some((node) => node.fqn === widget && node.members?.some((m) => m.status === 'implemented')));

    await vscode.commands.executeCommand('projectMapper.goToCode', device);
    const editor = vscode.window.activeTextEditor;
    assert.ok(editor?.document.fileName.endsWith('device.h'));
    assert.strictEqual(editor?.document.getText(editor.selection), 'Device');
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });
});

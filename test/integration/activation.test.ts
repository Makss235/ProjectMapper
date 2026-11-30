// Integration: the extension activates, contributes its views and opens the Panel (T-0.5, T-0.6).
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

const EXTENSION_ID = 'projectmapper.project-mapper';

async function api(): Promise<ProjectMapperTestApi> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>(EXTENSION_ID);
  assert.ok(ext, `extension ${EXTENSION_ID} is not installed`);
  return ext.activate();
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout: ${what}`)), ms)),
  ]);
}

suite('Activation', () => {
  test('activates and registers every command of the manifest (FR-E3)', async () => {
    await api();
    const commands = await vscode.commands.getCommands(true);
    const pkg = vscode.extensions.getExtension(EXTENSION_ID)?.packageJSON as { contributes: { commands: { command: string }[] } };
    const missing = pkg.contributes.commands.map((c) => c.command).filter((id) => !commands.includes(id));
    assert.deepStrictEqual(missing, [], 'commands without a handler');
  });

  test('manifest declares two Activity Bar containers with three views', () => {
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    const pkg = ext?.packageJSON as {
      contributes: { viewsContainers: { activitybar: { id: string }[] }; views: Record<string, { id: string }[]> };
      capabilities: { untrustedWorkspaces: { supported: boolean } };
      extensionKind: string[];
    };
    assert.deepStrictEqual(pkg.contributes.viewsContainers.activitybar.map((c) => c.id), ['projectMapper', 'projectMapperChanges']);
    assert.deepStrictEqual(pkg.contributes.views.projectMapper.map((v) => v.id), ['projectMapper.modules', 'projectMapper.diagrams']);
    assert.deepStrictEqual(pkg.contributes.views.projectMapperChanges.map((v) => v.id), ['projectMapper.draft']);
    assert.strictEqual(pkg.capabilities.untrustedWorkspaces.supported, false);
    assert.deepStrictEqual(pkg.extensionKind, ['workspace']);
  });

  test('openMap opens the Panel and completes the ready → init handshake', async () => {
    const testApi = await api();
    await vscode.commands.executeCommand('projectMapper.openMap');
    await withTimeout(testApi.panel.whenReady(), 30000, 'webview ready');
    assert.strictEqual(testApi.panel.isOpen, true);
    const tab = vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .find((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('projectMapper.panel'));
    assert.ok(tab, 'Project Mapper tab not found');
    // Second call reveals the same panel instead of creating another one.
    await vscode.commands.executeCommand('projectMapper.openMap');
    const tabs = vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .filter((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith('projectMapper.panel'));
    assert.strictEqual(tabs.length, 1);
  });
});

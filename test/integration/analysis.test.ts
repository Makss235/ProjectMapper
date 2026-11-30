// Integration: code analysis inside VS Code on the built bundle (T-1.1, T-1.11, T-1.14, FR-A1, FR-A2).
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';
import type { Indexer } from '../../src/extension/indexer';

const EXTENSION_ID = 'projectmapper.project-mapper';

async function indexer(): Promise<Indexer> {
  const ext = vscode.extensions.getExtension<ProjectMapperTestApi>(EXTENSION_ID);
  assert.ok(ext, 'extension is not installed');
  const api = await ext.activate();
  for (let i = 0; i < 100 && !api.indexer(); i++) await sleep(50);
  const ix = api.indexer();
  assert.ok(ix, 'indexer was not started');
  await ix.whenReady();
  await ix.whenIdle();
  return ix;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(what: string, cond: () => boolean, ms = 10000): Promise<void> {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error(`timeout: ${what}`);
    await sleep(25);
  }
}

function root(): vscode.Uri {
  const f = vscode.workspace.workspaceFolders?.[0];
  assert.ok(f, 'no workspace folder');
  return f.uri;
}

suite('Analysis', () => {
  test('tree-sitter works in the bundle and builds the IR of the sample project', async () => {
    const ix = await indexer();
    const ir = ix.index.ir;
    assert.deepStrictEqual(ir.sourceRoots, ['src']);
    assert.strictEqual(ir.elements.get('shop.models.Product')?.kind, 'class');
    assert.strictEqual(ir.elements.get('shop.models.Priced')?.kind, 'interface');
    assert.strictEqual(ir.elements.get('shop.models.Order.cancel')?.status, 'stub');
    assert.ok(ir.relations.some((r) => r.id === 'realization:shop.models.Product->shop.models.Priced'));
    assert.ok(ir.relations.some((r) => r.id === 'import:shop.services->shop.models'));
    assert.ok(![...ir.elements.values()].some((e) => e.location.file.startsWith('tests/')), 'tests must be excluded');
  });

  test('saving a file updates the IR (FR-A1.10)', async () => {
    const ix = await indexer();
    const uri = vscode.Uri.joinPath(root(), 'src/shop/tmp_ping.py');
    try {
      await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode('class Pinger:\n    def ping(self):\n        return 1\n'));
      await waitFor('new file indexed', () => ix.index.get('shop.tmp_ping.Pinger.ping')?.status === 'implemented');

      const doc = await vscode.workspace.openTextDocument(uri);
      const edit = new vscode.WorkspaceEdit();
      edit.insert(uri, new vscode.Position(3, 0), '\n    def pong(self):\n        pass\n');
      assert.ok(await vscode.workspace.applyEdit(edit));
      const started = Date.now();
      assert.ok(await doc.save());
      await waitFor('saved method indexed', () => ix.index.get('shop.tmp_ping.Pinger.pong')?.status === 'stub', 3000);
      assert.ok(Date.now() - started <= 1000, `update took ${Date.now() - started} ms`);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
      await vscode.workspace.fs.delete(uri).then(undefined, () => undefined);
    }
    await waitFor('deleted file removed', () => !ix.index.get('shop.tmp_ping'));
  });

  test('showIR opens the IR as JSON (T-1.14)', async () => {
    await indexer();
    await vscode.commands.executeCommand('projectMapper.showIR');
    const doc = vscode.window.activeTextEditor?.document;
    assert.ok(doc, 'no active editor');
    assert.strictEqual(doc.languageId, 'json');
    const json = JSON.parse(doc.getText()) as { elements: { id: string }[] };
    assert.ok(json.elements.some((e) => e.id === 'shop.services.OrderService'));
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  });

  test('reindex rebuilds the IR', async () => {
    const ix = await indexer();
    const before = ix.index.ir.version;
    await vscode.commands.executeCommand('projectMapper.reindex');
    await ix.whenIdle();
    assert.ok(ix.index.ir.version > before);
    assert.ok(ix.index.get('shop.services.OrderService'));
  });

  test('.diagrams is not created by analysis (STOR-02)', async () => {
    await indexer();
    const exists = await vscode.workspace.fs.stat(vscode.Uri.joinPath(root(), '.diagrams')).then(() => true, () => false);
    assert.strictEqual(exists, false);
  });
});

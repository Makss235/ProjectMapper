// Acceptance demo scenario of the MVP (§13.3) on psf/requests, inside a real VS Code. Every step
// that does not need a person is checked; the webview must lay out each level without errors.
import * as assert from 'node:assert';
import * as vscode from 'vscode';
import type { ProjectMapperTestApi } from '../../src/extension/extension';

let a: ProjectMapperTestApi;
const enc = new TextEncoder();
const dec = new TextDecoder();

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(what: string, cond: () => boolean, ms = 20000): Promise<void> {
  const until = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > until) throw new Error(`timeout: ${what}`);
    await sleep(50);
  }
}

function root(): vscode.Uri {
  const f = vscode.workspace.workspaceFolders?.[0];
  assert.ok(f, 'no workspace folder');
  return f.uri;
}

/** Waits until the webview reports the layout of `scopeKey` and checks that it did not fail. */
async function waitLayout(scopeKey: string, fromIndex: number): Promise<string> {
  let found: { level: string; message: string } | undefined;
  await waitFor(`layout of ${scopeKey}`, () => {
    found = a.panel.webviewLog.slice(fromIndex).find((m) => m.message.startsWith(`layout ${scopeKey}`));
    return found !== undefined;
  }, 30000);
  assert.ok(found && !found.message.includes('failed'), found?.message);
  return found.message;
}

async function show(arg: unknown): Promise<{ scopeKey: string; layout: string }> {
  const from = a.panel.webviewLog.length;
  const shown = a.panel.nextShow();
  await vscode.commands.executeCommand('projectMapper.openInPanel', arg);
  const model = await shown;
  return { scopeKey: model.scopeKey, layout: await waitLayout(model.scopeKey, from) };
}

suite('Demo scenario on psf/requests (§13.3)', () => {
  suiteSetup(async function () {
    this.timeout(120000);
    const ext = vscode.extensions.getExtension<ProjectMapperTestApi>('projectmapper.project-mapper');
    assert.ok(ext);
    a = await ext.activate();
    await waitFor('indexer', () => !!a.indexer() && !!a.analysis.draft && !!a.analysis.notes, 30000);
    await a.indexer()?.whenReady();
    await a.indexer()?.whenIdle();
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.workspace.fs.delete(vscode.Uri.joinPath(root(), '.diagrams'), { recursive: true, useTrash: false }).then(undefined, () => undefined);
    const errors = a.panel.webviewLog.filter((m) => m.level === 'error');
    assert.deepStrictEqual(errors, [], 'the webview reported errors');
  });

  test('2–3. analysis; Modules: requests → sessions.py → Session → methods with statuses; tests hidden', () => {
    const ix = a.indexer();
    assert.ok(ix);
    assert.deepStrictEqual(ix.index.ir.sourceRoots, ['src']);
    const tree = a.modulesTree;
    assert.ok(tree.getChildren().includes('requests'));
    assert.ok(!tree.getChildren().includes('tests'), 'tests must be hidden');
    assert.ok(tree.getChildren('requests').includes('requests.sessions'));
    assert.strictEqual(tree.getTreeItem('requests.sessions').label, 'sessions.py');
    assert.ok(tree.getChildren('requests.sessions').includes('requests.sessions.Session'));
    const send = tree.getTreeItem('requests.sessions.Session.send');
    assert.strictEqual((send.iconPath as vscode.ThemeIcon).id, 'symbol-method');
    // ThemeColor.id is not in the 1.90 typings, but the object carries it.
    const color: unknown = (send.iconPath as vscode.ThemeIcon).color;
    assert.strictEqual((color as { id?: string } | undefined)?.id, 'charts.green');
  });

  test('4. Open Project Map: project level with module cards and import edges', async () => {
    const r = await show({ kind: 'package', fqn: 'requests' });
    assert.strictEqual(r.scopeKey, 'package:requests');
    const model = a.panel.current.model;
    assert.ok(model);
    const sessions = model.nodes.find((n) => n.id === 'requests.sessions');
    assert.deepStrictEqual(sessions?.chips?.map((c) => c.label), ['SessionRedirectMixin', 'Session']);
    assert.ok(model.edges.some((e) => e.kind === 'import' && e.source === 'requests.sessions' && e.target === 'requests.adapters'));
  });

  test('5. sessions.py: Session → SessionRedirectMixin; breadcrumbs requests → sessions.py', async () => {
    const r = await show({ kind: 'module', fqn: 'requests.sessions' });
    assert.strictEqual(r.scopeKey, 'module:requests.sessions');
    const model = a.panel.current.model;
    assert.ok(model);
    assert.ok(model.edges.some((e) => e.id === 'inheritance:requests.sessions.Session->requests.sessions.SessionRedirectMixin'));
    assert.deepStrictEqual(model.breadcrumbs.slice(-2).map((b) => b.label), ['requests', 'sessions.py']);
  });

  test('6. Session: class level; inspector «Session · sessions.py · class» with the docstring', async () => {
    const r = await show({ kind: 'class', fqn: 'requests.sessions.Session' });
    assert.strictEqual(r.scopeKey, 'class:requests.sessions.Session');
    await waitFor('details', () => a.panel.lastDetails?.fqn === 'requests.sessions.Session');
    const d = a.panel.lastDetails;
    assert.strictEqual(d?.name, 'Session');
    assert.strictEqual(d?.location.file, 'src/requests/sessions.py');
    assert.ok(d?.description?.startsWith('A Requests session.'));
  });

  test('7. search HTTPAdapter → its class level', async () => {
    const hit = a.analysis.search.search('HTTPAdapter')[0];
    assert.strictEqual(hit.fqn, 'requests.adapters.HTTPAdapter');
    const r = await show(hit.fqn);
    assert.strictEqual(r.scopeKey, 'class:requests.adapters.HTTPAdapter');
  });

  test('8. from the code to the diagram (Show on Diagram) on Session.send', async () => {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(root(), 'src/requests/sessions.py'));
    const editor = await vscode.window.showTextDocument(doc);
    const line = doc.getText().split('\n').findIndex((l) => l.includes('def send(self, request'));
    assert.ok(line > 0);
    editor.selection = new vscode.Selection(line + 2, 8, line + 2, 8);
    const shown = a.panel.nextShow();
    await vscode.commands.executeCommand('projectMapper.revealInDiagram');
    assert.strictEqual((await shown).scopeKey, 'class:requests.sessions.Session');
    assert.strictEqual(a.panel.current.selected, 'requests.sessions.Session.send');
  });

  test('9. draft: Session.retry_later(delay: float) -> None → apply → a stub in the code; revert', async () => {
    const uri = vscode.Uri.joinPath(root(), 'src/requests/sessions.py');
    const original = dec.decode(await vscode.workspace.fs.readFile(uri));
    const draft = a.analysis.draft;
    assert.ok(draft);
    try {
      const res = draft.add({ op: 'addMethod', id: 'demo-1', owner: 'requests.sessions.Session', name: 'retry_later', params: [{ name: 'delay', type: 'float', kind: 'positional' }], returns: 'None', kind: 'instance' });
      assert.deepStrictEqual(res.errors, []);
      assert.strictEqual(draft.count, 1);
      assert.ok(a.panel.current.model?.nodes.some((n) => n.members?.some((m) => m.id === 'requests.sessions.Session.retry_later' && m.draft === 'added')), 'the draft method is drawn on the diagram');
      assert.strictEqual(await a.applyDraftForTests(), true);
      const after = dec.decode(await vscode.workspace.fs.readFile(uri));
      // The file keeps its line endings (FR-C2.2): with core.autocrlf on Windows they are CRLF.
      const eol = original.includes('\r\n') ? '\r\n' : '\n';
      assert.ok(after.includes(['    def retry_later(self, delay: float) -> None:', '        # TODO: Not implemented', '        pass', ''].join(eol)), 'stub with the file line endings');
      assert.strictEqual(after.replace(/\r\n/g, '\n').split('\n').length - original.replace(/\r\n/g, '\n').split('\n').length, 4, 'only the method lines are added');
      assert.strictEqual(draft.count, 0);
      assert.strictEqual(a.indexer()?.index.get('requests.sessions.Session.retry_later')?.status, 'stub');
      assert.strictEqual(await a.applyDraftForTests(true), true);
      assert.strictEqual(dec.decode(await vscode.workspace.fs.readFile(uri)), original);
    } finally {
      await vscode.workspace.fs.writeFile(uri, enc.encode(original));
      draft.manager.discardAll();
    }
  });

  test('10. the code is edited by hand and saved → the diagram is updated', async () => {
    await show({ kind: 'class', fqn: 'requests.sessions.Session' });
    const uri = vscode.Uri.joinPath(root(), 'src/requests/sessions.py');
    const doc = await vscode.workspace.openTextDocument(uri);
    const original = doc.getText();
    const line = original.split('\n').findIndex((l) => l.startsWith('    def mount(self'));
    try {
      const edit = new vscode.WorkspaceEdit();
      edit.insert(uri, new vscode.Position(line, 0), '    def ping(self):\n        pass\n\n');
      assert.ok(await vscode.workspace.applyEdit(edit));
      await doc.save();
      await waitFor('diagram update', () => !!a.panel.current.model?.nodes[0]?.members?.some((m) => m.id === 'requests.sessions.Session.ping' && m.status === 'stub'), 5000);
    } finally {
      await vscode.workspace.fs.writeFile(uri, enc.encode(original));
      await waitFor('restored', () => !a.indexer()?.index.get('requests.sessions.Session.ping'), 10000);
    }
  });

  test('11. export to Mermaid: classDiagram with SessionRedirectMixin <|-- Session', async () => {
    await show({ kind: 'module', fqn: 'requests.sessions' });
    await a.panel.exportMermaid('clipboard');
    const text = await vscode.env.clipboard.readText();
    assert.ok(text.startsWith('classDiagram\n'));
    assert.ok(text.includes('SessionRedirectMixin <|-- Session'));
  });

  test('12. a note to Session → .diagrams/notes/requests.sessions.json', async () => {
    const notes = a.analysis.notes;
    assert.ok(notes);
    await notes.set('requests.sessions.Session', 'Keeps settings between requests.');
    const file = dec.decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(root(), '.diagrams/notes/requests.sessions.json')));
    assert.strictEqual(file, '{\n  "notes": {\n    "requests.sessions.Session": "Keeps settings between requests."\n  },\n  "version": 1\n}\n');
    assert.ok(a.analysis.search.search('settings between').some((h) => h.fqn === 'requests.sessions.Session'));
    // The Panel (module level of sessions.py from step 11) marks the node with a note.
    await waitFor('note mark on the diagram', () => a.panel.current.model?.nodes.find((n) => n.id === 'requests.sessions.Session')?.hasNote === true);
    await notes.set('requests.sessions.Session', '');
  });

  test('13. git: M on Session after a change; HEAD ↔ working copy comparison', async function () {
    const git = a.analysis.git;
    await waitFor('git', () => !!git?.available, 15000).catch(() => undefined);
    if (!git?.available) this.skip();
    const uri = vscode.Uri.joinPath(root(), 'src/requests/sessions.py');
    const original = dec.decode(await vscode.workspace.fs.readFile(uri));
    try {
      await vscode.workspace.fs.writeFile(uri, enc.encode(original.replace('    def mount(self, prefix, adapter):', '    def pong(self):\n        return 1\n\n    def mount(self, prefix, adapter):')));
      // Statuses are recomputed 500 ms after the IR change: wait for the new method itself.
      await waitFor('git status A', () => git.statusOf('requests.sessions.Session.pong')?.mark === 'added');
      assert.strictEqual(git.statusOf('requests.sessions.Session')?.mark, 'modified');
      await waitFor('git mark on the diagram', () => a.panel.current.model?.nodes.find((n) => n.id === 'requests.sessions.Session')?.git === 'modified');
      const shown = a.compare.nextShow();
      await a.compare.compare('HEAD', '');
      const r = await shown;
      assert.deepStrictEqual(r.summary, { added: 1, removed: 0, modified: 0 });
    } finally {
      await vscode.workspace.fs.writeFile(uri, enc.encode(original));
    }
  });
});

// FR-C6 — custom diagrams: `.diagrams/diagrams/<id>.json` + manifest entries (STOR-01…06).
import * as vscode from 'vscode';
import type { FQN } from '../../shared/ir';
import type { CustomDiagram, Manifest } from '../../shared/storage';
import type { Indexer } from '../indexer';
import { t } from '../l10n';
import { MANIFEST_PATH } from '../storage/repo-storage';

/** STOR-04: slug of a title (latin letters, digits, `-`); `-2`, `-3`… on collisions. */
export function slugify(title: string, taken: ReadonlySet<string>): string {
  const translit: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
    р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  const base = title.toLowerCase().split('').map((ch) => translit[ch] ?? ch).join('')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'diagram';
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

export class CustomDiagrams {
  constructor(private readonly ix: Indexer) {}

  private manifest(): Manifest {
    return this.ix.currentManifest ?? { version: 1, language: this.ix.index.ir.language, diagrams: [] };
  }

  private async writeManifest(m: Manifest): Promise<void> {
    await this.ix.repoStorage.write(MANIFEST_PATH, 'manifest', m);
    await this.ix.reloadManifest();
  }

  async create(title: string, elements: FQN[] = []): Promise<string> {
    const m = this.manifest();
    const id = slugify(title, new Set(m.diagrams.map((d) => d.id)));
    const file = `diagrams/${id}.json`;
    const diagram: CustomDiagram = { version: 1, id, type: 'uml-class', title, elements: [...new Set(elements)] };
    await this.ix.repoStorage.write(`.diagrams/${file}`, 'diagram', diagram);
    await this.writeManifest({ ...m, diagrams: [...m.diagrams, { id, type: 'uml-class', title, file }] });
    return id;
  }

  async read(id: string): Promise<CustomDiagram | undefined> {
    const entry = this.manifest().diagrams.find((d) => d.id === id);
    return entry ? this.ix.repoStorage.read(`.diagrams/${entry.file}`, 'diagram') : undefined;
  }

  async addElements(id: string, fqns: FQN[]): Promise<void> {
    const entry = this.manifest().diagrams.find((d) => d.id === id);
    const d = await this.read(id);
    if (!entry || !d) return;
    const elements = [...d.elements];
    for (const f of fqns) if (!elements.includes(f)) elements.push(f);
    await this.ix.repoStorage.write(`.diagrams/${entry.file}`, 'diagram', { ...d, elements });
  }

  async removeElement(id: string, fqn: FQN): Promise<void> {
    const entry = this.manifest().diagrams.find((d) => d.id === id);
    const d = await this.read(id);
    if (!entry || !d) return;
    await this.ix.repoStorage.write(`.diagrams/${entry.file}`, 'diagram', { ...d, elements: d.elements.filter((e) => e !== fqn) });
  }

  async rename(id: string, title: string): Promise<void> {
    const m = this.manifest();
    const entry = m.diagrams.find((d) => d.id === id);
    const d = await this.read(id);
    if (!entry) return;
    if (d) await this.ix.repoStorage.write(`.diagrams/${entry.file}`, 'diagram', { ...d, title });
    await this.writeManifest({ ...m, diagrams: m.diagrams.map((x) => (x.id === id ? { ...x, title } : x)) });
  }

  async delete(id: string): Promise<void> {
    const m = this.manifest();
    const entry = m.diagrams.find((d) => d.id === id);
    if (!entry) return;
    await vscode.workspace.fs.delete(vscode.Uri.joinPath(this.ix.rootFolder.uri, '.diagrams', ...entry.file.split('/')), { useTrash: false }).then(undefined, () => undefined);
    await this.writeManifest({ ...m, diagrams: m.diagrams.filter((x) => x.id !== id) });
  }

  /** InputBox for a non-empty title. */
  static async askTitle(value?: string): Promise<string | undefined> {
    const title = await vscode.window.showInputBox({
      title: value ? t('Rename diagram') : t('New diagram'),
      prompt: t('Diagram title'),
      value,
      validateInput: (v) => (v.trim() === '' ? t('The title must not be empty') : undefined),
    });
    return title?.trim() || undefined;
  }

  /** QuickPick of diagrams. */
  async pick(): Promise<string | undefined> {
    const items = this.manifest().diagrams.map((d) => ({ label: d.title, description: d.id, id: d.id }));
    const newItem = { label: `$(add) ${t('New diagram…')}`, description: '', id: '' };
    const picked = await vscode.window.showQuickPick([...items, newItem], { title: t('Add to diagram') });
    if (!picked) return undefined;
    if (picked.id !== '') return picked.id;
    const title = await CustomDiagrams.askTitle();
    return title ? this.create(title) : undefined;
  }
}

// §5.6.1 — `.diagrams/` in the repository. STOR-01 (deterministic JSON), STOR-02 (the folder is
// created only on the first write of user data), STOR-03 (ajv validation; an invalid file is
// reported, never overwritten, and ignored), STOR-06 (atomic writes).
import Ajv, { type ValidateFunction } from 'ajv';
import diagramSchema from '../../../schemas/diagram.schema.json';
import manifestSchema from '../../../schemas/manifest.schema.json';
import notesSchema from '../../../schemas/notes.schema.json';
import { stringifyStable } from '../../core/util/json';
import type { CustomDiagram, Manifest, NotesFile } from '../../shared/storage';
import { decodeText, encodeText, type StorageFs } from './storage-fs';

export const DIAGRAMS_DIR = '.diagrams';
export const MANIFEST_PATH = `${DIAGRAMS_DIR}/manifest.json`;

export type SchemaName = 'manifest' | 'diagram' | 'notes';
type SchemaTypes = { manifest: Manifest; diagram: CustomDiagram; notes: NotesFile };

export interface InvalidFile {
  path: string;
  errors: string[];
}

export class RepoStorage {
  private readonly validators: Record<SchemaName, ValidateFunction>;
  /** Paths that failed validation; they are never overwritten (STOR-03). */
  private readonly invalid = new Set<string>();

  constructor(private readonly fs: StorageFs, private readonly onInvalid: (f: InvalidFile) => void = () => undefined) {
    const ajv = new Ajv({ allErrors: true, strict: false });
    this.validators = {
      manifest: ajv.compile(manifestSchema),
      diagram: ajv.compile(diagramSchema),
      notes: ajv.compile(notesSchema),
    };
  }

  /** Reads and validates a `.diagrams` file. Missing → undefined; invalid → reported, undefined. */
  async read<K extends SchemaName>(path: string, schema: K): Promise<SchemaTypes[K] | undefined> {
    const data = await this.fs.read(path);
    if (!data) {
      this.invalid.delete(path);
      return undefined;
    }
    let value: unknown;
    try {
      value = JSON.parse(decodeText(data));
    } catch (err) {
      this.markInvalid(path, [err instanceof Error ? err.message : String(err)]);
      return undefined;
    }
    const validate = this.validators[schema];
    if (!validate(value)) {
      this.markInvalid(path, (validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`.trim()));
      return undefined;
    }
    this.invalid.delete(path);
    return value as SchemaTypes[K];
  }

  readManifest(): Promise<Manifest | undefined> {
    return this.read(MANIFEST_PATH, 'manifest');
  }

  isInvalid(path: string): boolean {
    return this.invalid.has(path);
  }

  /** Writes a `.diagrams` file (STOR-01/02/06). Refuses to overwrite a file that failed validation. */
  async write<K extends SchemaName>(path: string, schema: K, value: SchemaTypes[K]): Promise<void> {
    if (!path.startsWith(`${DIAGRAMS_DIR}/`)) throw new Error(`RepoStorage: ${path} is outside ${DIAGRAMS_DIR}`);
    if (this.invalid.has(path)) throw new Error(`RepoStorage: ${path} is invalid and is not overwritten`);
    const validate = this.validators[schema];
    if (!validate(value)) throw new Error(`RepoStorage: refusing to write invalid ${schema} to ${path}`);
    await this.fs.writeAtomic(path, encodeText(stringifyStable(value)));
  }

  private markInvalid(path: string, errors: string[]): void {
    const first = !this.invalid.has(path);
    this.invalid.add(path);
    if (first) this.onInvalid({ path, errors });
  }
}

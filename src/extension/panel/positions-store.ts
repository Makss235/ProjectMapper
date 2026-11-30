// FR-B1.5 — saved node positions per scope (`positions.json` in workspace storage, §5.6.2).
import type { Positions } from '../../shared/diagram-model';
import type { PositionsFile } from '../../shared/storage';
import type { WorkspaceStorage } from '../storage/workspace-storage';

export const POSITIONS_FILE = 'positions.json';
const WRITE_DEBOUNCE_MS = 1000;

export class PositionsStore {
  private data: PositionsFile | undefined;
  private loading: Promise<PositionsFile> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly storage: WorkspaceStorage) {}

  private async load(): Promise<PositionsFile> {
    if (this.data) return this.data;
    this.loading ??= this.storage.readJson<PositionsFile>(POSITIONS_FILE).then((d) => {
      this.data = d && typeof d === 'object' ? d : {};
      return this.data;
    });
    return this.loading;
  }

  async get(scopeKey: string): Promise<Positions> {
    return { ...((await this.load())[scopeKey] ?? {}) };
  }

  async set(scopeKey: string, positions: Positions): Promise<void> {
    const d = await this.load();
    d[scopeKey] = positions;
    this.scheduleWrite();
  }

  async reset(scopeKey: string): Promise<void> {
    const d = await this.load();
    delete d[scopeKey];
    this.scheduleWrite();
  }

  private scheduleWrite(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), WRITE_DEBOUNCE_MS);
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.data) await this.storage.writeJson(POSITIONS_FILE, this.data);
  }
}

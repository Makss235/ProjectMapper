// FR-B1.2 — LRU cache of diagram models (20 entries). Key: scopeKey + irVersion + draftVersion +
// gitVersion + notesVersion + optionsHash.
import type { DiagramModel } from '../../shared/diagram-model';

export const MODEL_CACHE_SIZE = 20;

export interface ModelCacheKey {
  scopeKey: string;
  irVersion: number;
  draftVersion: number;
  gitVersion: number;
  notesVersion: number;
  optionsHash: string;
}

export class ModelCache {
  private readonly map = new Map<string, DiagramModel>();
  constructor(private readonly size = MODEL_CACHE_SIZE) {}

  static key(k: ModelCacheKey): string {
    return [k.scopeKey, k.irVersion, k.draftVersion, k.gitVersion, k.notesVersion, k.optionsHash].join('|');
  }

  get(key: ModelCacheKey, build: () => DiagramModel): DiagramModel {
    const k = ModelCache.key(key);
    const hit = this.map.get(k);
    if (hit) {
      this.map.delete(k);
      this.map.set(k, hit);
      return hit;
    }
    const model = build();
    this.map.set(k, model);
    while (this.map.size > this.size) this.map.delete(this.map.keys().next().value as string);
    return model;
  }

  clear(): void {
    this.map.clear();
  }

  get entries(): number {
    return this.map.size;
  }
}

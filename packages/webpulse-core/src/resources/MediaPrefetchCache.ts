import { CACHE_TTL_MS, MAX_CACHE_BYTES } from './ResourceBudget.js';

export class MediaPrefetchCache {
  private readonly entries = new Map<string, { blob: Blob; expires: number }>();
  private size = 0;
  get bytes(): number { return this.size; }
  get count(): number { return this.entries.size; }
  prune(now: number): void {
    for (const [path, entry] of this.entries) if (entry.expires <= now) this.remove(path);
  }
  private remove(path: string): void {
    const entry = this.entries.get(path);
    if (entry) { this.size -= entry.blob.size; this.entries.delete(path); }
  }
  has(path: string): boolean { return this.entries.has(path); }
  get(path: string, now: number): Blob | undefined {
    this.prune(now);
    const entry = this.entries.get(path);
    if (entry) { this.entries.delete(path); this.entries.set(path, entry); }
    return entry?.blob;
  }
  put(path: string, blob: Blob, now: number): void {
    if (!blob.size || blob.size > MAX_CACHE_BYTES) return;
    this.prune(now); this.remove(path);
    while (this.size + blob.size > MAX_CACHE_BYTES) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.remove(oldest);
    }
    this.entries.set(path, { blob, expires: now + CACHE_TTL_MS }); this.size += blob.size;
  }
}

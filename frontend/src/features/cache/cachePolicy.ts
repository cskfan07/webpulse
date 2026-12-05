export const CACHE_LIMIT = 2 * 1024 * 1024;
export const ENTRY_LIMIT = 256 * 1024;
export const MAX_ENTRIES = 64;
export const CATALOG_TTL = 5 * 60_000;
export const MEDIA_TTL = 24 * 60 * 60_000;
export interface CacheEntry { key: string; kind: 'catalog' | 'media'; value: unknown; bytes: number; savedAt: number; }
export function publicCacheKind(path: string): CacheEntry['kind'] | null {
  if (/^\/api\/products(?:\/[a-zA-Z0-9_-]+)?$/.test(path)) return 'catalog';
  if (/^\/media\/[a-zA-Z0-9_-]+-(?:high|low)\.webp$/.test(path)) return 'media';
  return null;
}
export function isFresh(entry: CacheEntry, now: number): boolean {
  const age = now - entry.savedAt;
  return Number.isFinite(age) && age >= 0 && age <= (entry.kind === 'catalog' ? CATALOG_TTL : MEDIA_TTL);
}
/** Deterministic oldest-first eviction; caller performs it in the same write transaction. */
export function retainedEntries(entries: CacheEntry[], now: number): CacheEntry[] {
  const sorted = entries.filter(e => isFresh(e, now) && Number.isInteger(e.bytes) && e.bytes > 0 && e.bytes <= ENTRY_LIMIT)
    .sort((a, b) => b.savedAt - a.savedAt || a.key.localeCompare(b.key));
  let bytes = 0;
  return sorted.filter(e => { if (bytes + e.bytes > CACHE_LIMIT) return false; bytes += e.bytes; return true; }).slice(0, MAX_ENTRIES);
}

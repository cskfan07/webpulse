import { CACHE_LIMIT, ENTRY_LIMIT, isFresh, publicCacheKind, retainedEntries, type CacheEntry } from './cachePolicy';
const DB_NAME = 'webpulse-public-v1';
const STORE = 'resources';
export const OPTIMIZATION_PREF = 'webpulse-optimization-v1';
const SHELL_POLICY = 'webpulse-shell-policy-v1';
const POLICY_PATH = '/__webpulse_shell_enabled__';
export function savedOptimization(): boolean { try { return localStorage.getItem(OPTIMIZATION_PREF) === 'on'; } catch { return false; } }
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error('Public storage unavailable'));
  });
}
function transactionDone(tx: IDBTransaction): Promise<void> { return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(new Error('Storage transaction failed')); }); }
interface Status { enabled: boolean; hits: number; misses: number; writes: number; errors: number; entries: number | null; bytes: number | null; shell: string; }
let status: Status = { enabled: savedOptimization(), hits: 0, misses: 0, writes: 0, errors: 0, entries: null, bytes: null, shell: 'Not prepared' };
let epoch = 0;
const listeners = new Set<() => void>();
function publish(changes: Partial<Status>) { status = { ...status, ...changes }; listeners.forEach(fn => fn()); }
let shellTask = Promise.resolve();
export function setCacheEnabled(enabled: boolean): void {
  if (status.enabled !== enabled) { epoch++; publish({ enabled }); }
  try { localStorage.setItem(OPTIMIZATION_PREF, enabled ? 'on' : 'off'); } catch { /* storage can be unavailable */ }
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !('caches' in window)) { publish({ shell: 'Production HTTPS / localhost only' }); return; }
  // Serialize policy changes so rapid toggling cannot leave an older enabled flag behind.
  shellTask = shellTask.then(async () => {
    const policy = await caches.open(SHELL_POLICY);
    if (status.enabled) {
      await policy.put(POLICY_PATH, new Response('enabled'));
      const existing = navigator.onLine === false ? await navigator.serviceWorker.getRegistration('/') : undefined;
      const registration = existing ?? await navigator.serviceWorker.register('/webpulse-sw.js', { scope: '/' });
      if (registration.active) publish({ shell: 'Installed' });
      else {
        publish({ shell: 'Installing' });
        const worker = registration.installing ?? registration.waiting;
        worker?.addEventListener('statechange', () => { if (status.enabled) publish({ shell: worker.state === 'activated' ? 'Installed' : worker.state === 'redundant' ? 'Install failed' : 'Installing' }); });
      }
    } else { await policy.delete(POLICY_PATH); publish({ shell: 'Bypassed' }); }
  }).catch(() => publish({ errors: status.errors + 1, shell: 'Unavailable' }));
}
function keyFor(origin: string, path: string): string { return new URL(path, new URL(origin, window.location.href)).href; }
export const publicCache = {
  getSnapshot: () => status,
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  async read<T>(origin: string, path: string): Promise<{ value: T; savedAt: number } | null> {
    const kind = publicCacheKind(path); if (!status.enabled || !kind) return null;
    const generation = epoch;
    let db: IDBDatabase | undefined;
    try {
      db = await openDatabase();
      const entry = await new Promise<CacheEntry | undefined>((resolve, reject) => {
        const request = db!.transaction(STORE).objectStore(STORE).get(keyFor(origin, path));
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      if (!status.enabled || epoch !== generation) return null;
      if (!entry || entry.kind !== kind || !isFresh(entry, Date.now())) { publish({ misses: status.misses + 1 }); return null; }
      publish({ hits: status.hits + 1 }); return { value: entry.value as T, savedAt: entry.savedAt };
    } catch { publish({ errors: status.errors + 1 }); return null; } finally { db?.close(); }
  },
  async write(origin: string, path: string, value: unknown): Promise<void> {
    const kind = publicCacheKind(path); if (!status.enabled || !kind) return;
    const generation = epoch;
    let db: IDBDatabase | undefined;
    try {
      const bytes = value instanceof Blob ? value.size : new TextEncoder().encode(JSON.stringify(value)).byteLength;
      if (bytes <= 0 || bytes > ENTRY_LIMIT || (kind === 'media' && (!(value instanceof Blob) || value.type !== 'image/webp')) || (kind === 'catalog' && (value === null || typeof value !== 'object' || value instanceof Blob))) return;
      const entry: CacheEntry = { key: keyFor(origin, path), kind, value, bytes, savedAt: Date.now() };
      db = await openDatabase();
      if (!status.enabled || epoch !== generation) return;
      const tx = db.transaction(STORE, 'readwrite'); const done = transactionDone(tx); const store = tx.objectStore(STORE);
      store.put(entry);
      const all = store.getAll(); let retained: CacheEntry[] = [];
      all.onsuccess = () => {
        if (!status.enabled || epoch !== generation) { tx.abort(); return; }
        const entries = all.result as CacheEntry[]; retained = retainedEntries(entries, Date.now());
        const keys = new Set(retained.map(e => e.key)); entries.forEach(e => { if (!keys.has(e.key)) store.delete(e.key); });
      };
      await done;
      if (status.enabled && epoch === generation) publish({ writes: status.writes + 1, entries: retained.length, bytes: retained.reduce((sum, e) => sum + e.bytes, 0) });
    } catch { publish({ errors: status.errors + 1 }); } finally { db?.close(); }
  },
};
export { CACHE_LIMIT };

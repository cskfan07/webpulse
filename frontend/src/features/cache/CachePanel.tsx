import { useSyncExternalStore } from 'react';
import { publicCache, CACHE_LIMIT } from './publicCache';
export function CachePanel() {
  const s = useSyncExternalStore(publicCache.subscribe, publicCache.getSnapshot);
  return <section className="prefetch-status" aria-label="Persistent public cache">
    <h3>Persistent cache</h3><p>{s.enabled ? 'Public resources retained on this device.' : 'Bypassed in Shadow mode.'}</p>
    <dl><div><dt>App shell</dt><dd>{s.shell}</dd></div>
      <div><dt>Read hits / misses</dt><dd>{s.hits} / {s.misses}</dd></div>
      <div><dt>Successful writes / storage errors</dt><dd>{s.writes} / {s.errors}</dd></div>
      <div><dt>Entries after last write</dt><dd>{s.entries ?? '—'}</dd></div>
      <div><dt>Payload storage / budget</dt><dd>{s.bytes === null ? '—' : `${(s.bytes / 1024).toFixed(1)} KiB`} / {CACHE_LIMIT / 1024} KiB</dd></div></dl>
    <p>Catalog copies expire after 5 minutes; media after 24 hours. Private APIs are never retained. Shell storage is separate.</p>
  </section>;
}

import { useEffect, useRef, useState, useSyncExternalStore, type ImgHTMLAttributes } from 'react';
import { API_URL } from '../../services/api';
import { publicMediaManager } from './publicMediaManager';
import { publicCache } from '../cache/publicCache';
import { ENTRY_LIMIT, publicCacheKind } from '../cache/cachePolicy';

type MediaImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { path: string };
async function fetchImage(path: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(`${API_URL}${path}`, { signal, credentials: 'omit', redirect: 'error' });
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/webp' || !response.body) throw new Error('Invalid image');
  const reader = response.body.getReader(); const chunks: ArrayBuffer[] = []; let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      bytes += value.byteLength; if (bytes > ENTRY_LIMIT) throw new Error('Image exceeds cache limit');
      chunks.push(Uint8Array.from(value).buffer);
    }
    return new Blob(chunks, { type: 'image/webp' });
  } finally { await reader.cancel().catch(() => undefined); }
}
function CachedMediaImage({ path, optimized, ...props }: MediaImageProps & { optimized: boolean }) {
  const [src, setSrc] = useState<string>();
  const [alternate, setAlternate] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const controller = new AbortController(); let objectUrl: string | undefined;
    let observer: IntersectionObserver | undefined;
    let started = false;
    const show = (blob: Blob, fallback = false) => { if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setSrc(objectUrl); setAlternate(fallback); } };
    const load = async () => {
      if (started || controller.signal.aborted) return; started = true; observer?.disconnect();
      const prefetched = optimized ? publicMediaManager.acquire(path, true) : undefined;
      if (prefetched) { show(prefetched); return; }
      const cached = await publicCache.read<Blob>(API_URL, path);
      if (controller.signal.aborted) return;
      if (cached && cached.value instanceof Blob) { show(cached.value); return; }
      try {
        if (navigator.onLine === false) throw new Error('Offline');
        const blob = await fetchImage(path, controller.signal);
        if (!controller.signal.aborted) { show(blob); void publicCache.write(API_URL, path, blob); }
      } catch {
        if (controller.signal.aborted) return;
        const otherPath = path.endsWith('-low.webp') ? path.replace(/-low\.webp$/, '-high.webp') : path.replace(/-high\.webp$/, '-low.webp');
        const other = await publicCache.read<Blob>(API_URL, otherPath);
        if (controller.signal.aborted) return;
        if (other && other.value instanceof Blob) show(other.value, true);
        else setSrc(`${API_URL}${path}`);
      }
    };
    if (props.loading === 'lazy' && ref.current && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) void load(); }, { rootMargin: '150px' });
      observer.observe(ref.current);
    } else void load();
    return () => { observer?.disconnect(); controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path, optimized, props.loading]);
  return <img {...props} ref={ref} src={src} title={alternate ? "Retained alternate image quality" : props.title} data-cached-alternate={alternate || undefined} />;
}
/** OFF bypasses persistent and speculative caches, preserving native image loading. */
export function AdaptiveImage({ path, optimized, ...props }: MediaImageProps & { optimized: boolean }) {
  const { enabled } = useSyncExternalStore(publicCache.subscribe, publicCache.getSnapshot);
  return enabled && publicCacheKind(path) === 'media' ? <CachedMediaImage key={path} path={path} optimized={optimized} {...props} /> : <img {...props} src={`${API_URL}${path}`} />;
}

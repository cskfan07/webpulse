import { publicCache } from '../features/cache/publicCache';
import { publicCompression } from '../features/compression/publicCompression';
import type { RequestPriority } from '@webpulse/core';
import { publicRequestScheduler } from '../features/requests/publicRequestScheduler';

export class PublicHttpError extends Error { constructor(readonly status: number) { super(`Request failed (${status})`); } }
export const API_URL = (import.meta.env.VITE_NETWORK_LAB === '1' || import.meta.env.VITE_SAME_ORIGIN === '1') ? '' : (import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

/** Explicitly allow only public catalog reads; private/mutation APIs never enter this scheduler. */
export async function getJson<T>(path: string, signal?: AbortSignal, priority: RequestPriority = 'foreground', params?: URLSearchParams): Promise<T> {
  if (!/^\/api\/products(?:\/[a-zA-Z0-9_-]+)?$/.test(path)) throw new Error('Unsupported public catalog route');
  if (params && (path !== '/api/products' || [...params.keys()].some(key => !['q', 'category', 'sort', 'max_price', 'in_stock_only'].includes(key)))) throw new Error('Unsupported public catalog parameters');
  const query = params?.toString();
  const url = `${API_URL}${path}${query ? `?${query}` : ''}`;
  return publicRequestScheduler.request<T>(url, priority, async requestSignal => {
    const encoding = publicCompression.begin();
    const requestUrl = encoding === 'gzip' ? `${url}${query ? '&' : '?'}wp_encoding=gzip` : url;
    const bounded = !params && publicCache.getSnapshot().enabled;
    const timeoutController = new AbortController();
    const abort = () => timeoutController.abort();
    if (bounded) requestSignal.addEventListener('abort', abort, { once: true });
    if (requestSignal.aborted) abort();
    const timeout = bounded ? setTimeout(abort, 8000) : undefined;
    try {
      const response = await fetch(requestUrl, { signal: bounded ? timeoutController.signal : requestSignal, credentials: 'omit', redirect: 'error', ...(bounded ? { cache: 'no-store' as const } : {}) });
      if (!response.ok) throw new PublicHttpError(response.status);
      const result = await response.json() as T;
      if (!requestSignal.aborted && !timeoutController.signal.aborted) {
        publicCompression.record(response.headers);
        if (!params) void publicCache.write(API_URL, path, result);
      }
      return result;
    } finally { clearTimeout(timeout); requestSignal.removeEventListener('abort', abort); }
  }, signal);
}

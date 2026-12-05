import { publicCache } from '../cache/publicCache';
import { API_URL, PublicHttpError } from '../../services/api';
import { useEffect, useState } from 'react';
import { fetchProduct } from './productApi';
import { withDetailDeadline } from './productDetailRequest';
import type { ProductDetails } from './product.types';

type DetailState = { id: string; attempt: number; product: ProductDetails | null; cachedAt: number | null; error: string };

/** Owned by App, outside the account-keyed private subtree. Only route or explicit retry starts a load. */
export function useProductDetails(id: string | null) {
  const [state, setState] = useState<DetailState | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) { setState(null); return; }
    const controller = new AbortController();
    const initial = { id, attempt, product: null, cachedAt: null, error: '' };
    setState(initial);
    const request = navigator.onLine === false && publicCache.getSnapshot().enabled
      ? Promise.reject(new Error('Offline'))
      : withDetailDeadline(signal => fetchProduct(id, signal), controller.signal);
    request.then(result => {
      if (!controller.signal.aborted) setState({ ...initial, product: result });
    }).catch(async error => {
      if (controller.signal.aborted) return;
      const retained = error instanceof PublicHttpError && error.status < 500 ? null : await publicCache.read<ProductDetails>(API_URL, `/api/products/${encodeURIComponent(id)}`);
      if (controller.signal.aborted) return;
      if (retained && publicCache.getSnapshot().enabled) setState({ ...initial, product: retained.value, cachedAt: retained.savedAt });
      else setState({ ...initial, error: error instanceof Error ? error.message : 'Product unavailable' });
    });
    return () => controller.abort();
  }, [id, attempt]);
  // Ignore a previous route/retry's result even in the render before effect cleanup.
  const current = state && state.id === id && state.attempt === attempt ? state : null;
  return { product: current?.product ?? null, error: current?.error ?? '', cachedAt: current?.cachedAt ?? null, retry: () => setAttempt(value => value + 1) };
}

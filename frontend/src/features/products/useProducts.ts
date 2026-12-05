import { publicCache } from '../cache/publicCache';
import { API_URL, PublicHttpError } from '../../services/api';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AdaptiveCatalogSync, type EngineSnapshot } from '@webpulse/core';
import { fetchProducts } from './productApi';
import type { Product } from './product.types';

export function useProducts(visible: boolean, snapshot: EngineSnapshot) {
  const [sync] = useState(() => new AdaptiveCatalogSync());
  const syncStatus = useSyncExternalStore(sync.subscribe, sync.getSnapshot);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshDelayed, setRefreshDelayed] = useState(false);
  const hasCatalog = useRef(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [cached, setCached] = useState(false);
  useEffect(() => {
    sync.start(async (priority, signal) => {
      if (!hasCatalog.current && priority === 'foreground') { setLoading(true); setError(''); }
      try {
        // Use retained data immediately on an offline start; this is not a successful sync.
        if (!hasCatalog.current && navigator.onLine === false && publicCache.getSnapshot().enabled) throw new Error('Offline');
        const result = await fetchProducts(signal, priority);
        if (!signal.aborted) {
          hasCatalog.current = true; setProducts(result); setLoadedAt(Date.now()); setCached(false); setError(''); setRefreshDelayed(false);
        }
      } catch (failure) {
        if (!signal.aborted) {
          if (!hasCatalog.current && (!(failure instanceof PublicHttpError) || failure.status >= 500)) {
            const retained = await publicCache.read<Product[]>(API_URL, '/api/products');
            if (!signal.aborted && retained && publicCache.getSnapshot().enabled && Array.isArray(retained.value)) {
              hasCatalog.current = true; setProducts(retained.value); setLoadedAt(retained.savedAt); setCached(true); setError('');
            }
          }
          if (!signal.aborted) {
            if (hasCatalog.current) setRefreshDelayed(true);
            else setError(failure instanceof Error ? failure.message : 'Catalog unavailable');
          }
        }
        throw failure;
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    });
    return () => sync.stop();
  }, [sync]);
  useEffect(() => {
    const update = () => sync.update(snapshot, { visible, tabVisible: !document.hidden, online: navigator.onLine !== false });
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('offline', update);
    window.addEventListener('online', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('online', update);
    };
  }, [sync, snapshot, visible]);
  return { products, loading, error, refreshDelayed, syncStatus, loadedAt, cached, retry: () => sync.refreshNow() };
}

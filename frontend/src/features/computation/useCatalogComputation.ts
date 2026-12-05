import { useEffect, useState } from 'react';
import { computationPolicy, type EngineSnapshot, type ComputationLocation, type ComputationPolicy } from '@webpulse/core';
import { catalogQueryParams, filterProducts, hasCatalogCriteria, type CatalogCriteria } from '../products/catalogFilters';
import { computeCatalogOnServer } from '../products/productApi';
import type { Product } from '../products/product.types';

interface Execution {
  key: string;
  products: Product[];
  error: string;
  durationMs: number;
  location: ComputationLocation;
}
export interface CatalogComputationStatus {
  policy: ComputationPolicy;
  pending: boolean;
  browserCompleted: number;
  serverCompleted: number;
  failed: number;
  last: { location: ComputationLocation; durationMs: number; count: number } | null;
}

export function useCatalogComputation(snapshot: EngineSnapshot, products: Product[], loadedAt: number | null, visible: boolean, criteria: CatalogCriteria) {
  const { query, category, sort, maxPrice, inStockOnly } = criteria;
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Execution | null>(null);
  const [metrics, setMetrics] = useState({ browserCompleted: 0, serverCompleted: 0, failed: 0, last: null as CatalogComputationStatus['last'] });
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);
  const hasQuery = hasCatalogCriteria(criteria);
  const policy = computationPolicy(snapshot, { hasQuery, catalogLoadedAt: loadedAt, itemCount: products.length, online });
  const location = policy.effective;
  const key = JSON.stringify([catalogQueryParams(criteria).toString(), location, loadedAt, attempt]);
  const execute = visible && hasQuery;
  useEffect(() => {
    if (!execute) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const finish = (items: Product[], error: string, started: number) => {
      if (controller.signal.aborted) return;
      const durationMs = Math.max(0, performance.now() - started);
      setResult({ key, products: items, error, durationMs, location });
      setMetrics(old => ({
        browserCompleted: old.browserCompleted + Number(!error && location === 'browser'),
        serverCompleted: old.serverCompleted + Number(!error && location === 'server'),
        failed: old.failed + Number(Boolean(error)),
        last: error ? old.last : { location, durationMs, count: items.length },
      }));
    };
    // A local operation runs immediately; remote input is debounced and stale requests are cancelled.
    const timer = setTimeout(() => {
      const started = performance.now();
      if (location === 'browser') {
        finish(filterProducts(products, query, category, sort, { maxPrice, inStockOnly }), '', started);
        return;
      }
      // Settle a hung foreground computation without replaying it or showing obsolete results.
      timeout = setTimeout(() => { finish([], 'Catalog query timed out.', started); controller.abort(); }, 8000);
      computeCatalogOnServer({ query, category, sort, maxPrice, inStockOnly }, controller.signal)
        .then(items => finish(items, '', started))
        .catch(error => finish([], error instanceof Error ? error.message : 'Catalog query failed.', started))
        .finally(() => clearTimeout(timeout));
    }, location === 'browser' ? 0 : 180);
    return () => { clearTimeout(timer); clearTimeout(timeout); controller.abort(); };
  }, [execute, key, location, products, query, category, sort, maxPrice, inStockOnly]);
  const current = execute && result?.key === key ? result : null;
  const pending = execute && !current;
  const status: CatalogComputationStatus = { policy, pending, ...metrics };
  return { hasQuery, products: hasQuery ? current?.products ?? [] : products, error: current?.error ?? '', pending, status, retry: () => setAttempt(value => value + 1) };
}

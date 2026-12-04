import { useEffect, useState } from 'react';
import { fetchProducts } from './productApi';
import type { Product } from './product.types';

export function useProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError('');
    fetchProducts(controller.signal).then(result => {
      if (!controller.signal.aborted) setProducts(result);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Catalog unavailable');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt]);
  return { products, loading, error, retry: () => setAttempt(value => value + 1) };
}

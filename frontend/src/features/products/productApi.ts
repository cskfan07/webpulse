import { catalogQueryParams, type CatalogCriteria } from './catalogFilters';
import type { RequestPriority } from '@webpulse/core';
import { getJson } from '../../services/api';
import type { Product, ProductDetails } from './product.types';
export const fetchProducts = (signal?: AbortSignal, priority: RequestPriority = 'foreground') => getJson<Product[]>('/api/products', signal, priority);

export const fetchProduct = (id: string, signal?: AbortSignal) =>
  getJson<ProductDetails>(`/api/products/${encodeURIComponent(id)}`, signal);

export const computeCatalogOnServer = (criteria: CatalogCriteria, signal: AbortSignal) =>
  getJson<Product[]>('/api/products', signal, 'foreground', catalogQueryParams(criteria));

import { getJson } from '../../services/api';
import type { Product } from './product.types';
export const fetchProducts = (signal?: AbortSignal) => getJson<Product[]>('/api/products', signal);

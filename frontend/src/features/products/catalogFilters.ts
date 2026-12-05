import type { Product } from './product.types';

export type CatalogSort = 'featured' | 'price-low' | 'price-high' | 'name';
export type CatalogCategory = { name: string; count: number };

export function getCategories(products: Product[]): CatalogCategory[] {
  const counts = new Map<string, number>();
  for (const product of products) {
    counts.set(product.category, (counts.get(product.category) ?? 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ name, count }));
}

export type CatalogConstraints = { maxPrice?: number; inStockOnly?: boolean };

export function filterProducts(products: Product[], query: string, category: string, sort: CatalogSort, constraints: CatalogConstraints = {}): Product[] {
  const search = query.trim().toLowerCase();
  const results = products.filter(product => {
    const matchesCategory = !category || product.category === category;
    const matchesQuery = `${product.name} ${product.category} ${product.description}`.toLowerCase().includes(search);
    const matchesPrice = constraints.maxPrice === undefined || product.price_inr <= constraints.maxPrice;
    const matchesStock = !constraints.inStockOnly || product.in_stock;
    return matchesCategory && matchesQuery && matchesPrice && matchesStock;
  });
  if (sort === 'price-low') results.sort((a, b) => a.price_inr - b.price_inr);
  if (sort === 'price-high') results.sort((a, b) => b.price_inr - a.price_inr);
  if (sort === 'name') results.sort((a, b) => {
    const x = a.name.toLowerCase(), y = b.name.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return results;
}

export interface CatalogCriteria extends CatalogConstraints { query: string; category: string; sort: CatalogSort }
export function hasCatalogCriteria(criteria: CatalogCriteria): boolean {
  return Boolean(criteria.query.trim() || criteria.category || criteria.sort !== 'featured' || criteria.maxPrice !== undefined || criteria.inStockOnly);
}
export function catalogQueryParams(criteria: CatalogCriteria): URLSearchParams {
  const params = new URLSearchParams();
  if (criteria.query.trim()) params.set('q', criteria.query.trim());
  if (criteria.category) params.set('category', criteria.category);
  if (criteria.sort !== 'featured') params.set('sort', criteria.sort);
  if (criteria.maxPrice !== undefined) params.set('max_price', String(criteria.maxPrice));
  if (criteria.inStockOnly) params.set('in_stock_only', 'true');
  return params;
}

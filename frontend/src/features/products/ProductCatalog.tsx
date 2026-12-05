import type { ImageQuality, CatalogSyncStatus } from '@webpulse/core';
import { ProductCard } from './ProductCard';
import { CatalogControls } from './CatalogControls';
import type { Product } from './product.types';
import type { CatalogSort } from './catalogFilters';
import type { useCatalogComputation } from '../computation/useCatalogComputation';

type CatalogProps = {
  products: Product[]; loading: boolean; error: string; refreshDelayed: boolean; cached: boolean; syncStatus: CatalogSyncStatus; retry: () => void;
  visible: boolean; quality: ImageQuality; query: string; category: string; onClear: () => void;
  sort: CatalogSort; onSort: (value: CatalogSort) => void; maxPrice: string; onPrice: (value: string) => void;
  inStockOnly: boolean; onStock: (value: boolean) => void; computation: ReturnType<typeof useCatalogComputation>;
};

export function ProductCatalog({ loading, error, refreshDelayed, cached, syncStatus, retry, visible, quality, query, category, onClear, sort, onSort, maxPrice, onPrice, inStockOnly, onStock, computation }: CatalogProps) {
  const filtered = computation.products;
  if (!visible) return null;
  return <section id="catalog" className="catalog" aria-labelledby="catalog-title">
    <div className="section-heading"><div><span className="eyebrow">THE COLLECTION</span><h2 id="catalog-title">{category || 'Explore the collection'}</h2></div></div>
    <CatalogControls sort={sort} onSort={onSort} maxPrice={maxPrice} onPrice={onPrice} inStockOnly={inStockOnly} onStock={onStock} />
    {(cached || refreshDelayed || syncStatus.stale) && <div className="catalog-refresh-notice" role="status"><span>{cached ? 'Offline copy from persistent storage.' : syncStatus.stale ? 'Showing previously loaded catalog.' : 'Catalog refresh delayed.'} Prices and availability will be verified at checkout.</span><button type="button" className="text-link" onClick={retry}>Refresh now</button></div>}
    {computation.hasQuery && computation.status.policy.effective === 'browser' && <p className="fine-print">Filtering the loaded catalog on this device. Stock and prices are confirmed at checkout.</p>}
    {loading && !computation.hasQuery ? <p className="catalog-message" role="status">Loading catalog…</p> : error && !computation.hasQuery ? <div className="catalog-message" role="alert"><p>Catalog unavailable. {error}</p><button className="secondary-button" onClick={retry}>Retry</button></div> : computation.pending ? <p className="catalog-message" role="status">Finding matching products…</p> : computation.error ? <div className="catalog-message" role="alert"><p>{computation.error}</p><button className="secondary-button" onClick={computation.retry}>Retry search</button></div> : <>
      <div className="catalog-summary"><p role="status">{filtered.length} {filtered.length === 1 ? 'product' : 'products'}{query.trim() ? ` matching “${query.trim()}”` : ''}</p>{(query || category || maxPrice || inStockOnly || sort !== 'featured') && <button className="text-link" onClick={onClear}>Clear filters</button>}</div>
      {filtered.length ? <div className="product-grid">{filtered.map(product => <ProductCard key={product.id} product={product} quality={quality} />)}</div> : <div className="catalog-message"><p>No products found.</p><button className="secondary-button" onClick={onClear}>View all products</button></div>}
    </>}
  </section>;
}

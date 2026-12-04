import { useState } from 'react';
import type { ImageQuality } from '@webpulse/core';
import { ProductCard } from './ProductCard';
import { useProducts } from './useProducts';
export function ProductCatalog({ quality }: { quality: ImageQuality }) {
  const { products, loading, error, retry } = useProducts();
  const [query, setQuery] = useState('');
  const filtered = products.filter(p => `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <section id="catalog" className="catalog">
    <div className="section-heading"><div><span className="eyebrow">THE COLLECTION</span><h2>Everyday technology.</h2></div><input aria-label="Search products" placeholder="Search products" value={query} onChange={e => setQuery(e.target.value)} /></div>
    {loading ? <p role="status">Loading catalog…</p> : error ? <div role="alert">Catalog unavailable. {error} <button onClick={retry}>Retry</button></div> : <div className="product-grid">{filtered.map(product => <ProductCard key={product.id} product={product} quality={quality} />)}{filtered.length === 0 && <p>No products found.</p>}</div>}
  </section>;
}

import type { EngineSnapshot, ImageQuality } from '@webpulse/core';
import { SaveProduct } from '../saved/SavedProductsPage';
import { AddToCart } from '../shopping/AddToCart';
import { ProductGallery, type PreviewVisit } from './ProductGallery';
import { formatPrice } from './productFormatting';
import type { useProductDetails } from './useProductDetails';

export function ProductDetailsPage({ detail, quality, signedIn, snapshot, allowAutoplay, previewVisit }: { detail: ReturnType<typeof useProductDetails>; quality: ImageQuality; signedIn: boolean; snapshot: EngineSnapshot; allowAutoplay: boolean; previewVisit: PreviewVisit }) {
  const { product, error, cachedAt, retry } = detail;
  return <section id="product-details" className="product-detail" aria-labelledby="detail-title" tabIndex={-1}>
    <nav className="detail-breadcrumb" aria-label="Breadcrumb"><a href="#top">Home</a><span>/</span><a href="#catalog">Collection</a>{product && <><span>/</span><span>{product.name}</span></>}</nav>
    {error ? <div className="catalog-message" role="alert"><h1 id="detail-title">Product unavailable</h1><p>{error}</p><button className="secondary-button" onClick={retry}>Try again</button></div>
      : !product ? <h1 id="detail-title" className="catalog-message" role="status">Loading product…</h1>
      : <>
        {cachedAt !== null && <div className="catalog-refresh-notice" role="status"><span>Offline product copy · {new Date(cachedAt).toLocaleTimeString()}. Stock and price require server verification.</span><button className="text-link" onClick={retry}>Refresh now</button></div>}
        <div className="detail-layout">
          <ProductGallery key={product.id} product={product} quality={quality} snapshot={snapshot} allowAutoplay={allowAutoplay} previewVisit={previewVisit} />
          <div className="detail-copy">
            <span className="eyebrow">{product.category}</span>
            <h1 id="detail-title">{product.name}</h1>
            <p className="detail-description">{product.description}</p>
            <div className="detail-price"><strong>{formatPrice(product.price_inr)}</strong><span className={product.in_stock ? 'stock-available' : 'muted'}>{product.in_stock ? 'In stock' : 'Unavailable'}</span></div>
            {product.specifications.length > 0 && <section className="detail-specifications" aria-labelledby="spec-title"><h2 id="spec-title">The essentials</h2>
              <dl>{product.specifications.map(spec => <div key={spec.label}><dt>{spec.label}</dt><dd>{spec.value}</dd></div>)}</dl>
            </section>}
            <AddToCart productId={product.id} name={product.name} price={product.price_inr} available={product.in_stock} signedIn={signedIn} />
            <SaveProduct productId={product.id} signedIn={signedIn} />
            <p className="detail-note">Demonstration catalog. No real payments.</p>
            <a className="detail-back" href="#catalog">← Continue exploring</a>
          </div>
        </div>
      </>}
  </section>;
}

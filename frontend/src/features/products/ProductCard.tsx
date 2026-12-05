import type { ImageQuality } from '@webpulse/core';
import { useEffect } from 'react';
import { AdaptiveImage } from '../resources/AdaptiveImage';
import { publicMediaManager } from '../resources/publicMediaManager';
import type { Product } from './product.types';
import { selectImagePath } from './mediaPolicy';
import { formatPrice } from './productFormatting';
import { productHref } from '../../routes/productRoute';

export function ProductCard({ product, quality }: { product: Product; quality: ImageQuality }) {
  const imagePath = selectImagePath(product, quality);
  const context = `catalog:${product.id}`;
  const preview = product.preview_media;
  const clear = () => publicMediaManager.setContext(context, []);
  const propose = () => {
    if (preview) publicMediaManager.setContext(context, [{ path: preview.path, bytes: preview.bytes, priority: 80 }]);
  };
  useEffect(() => () => publicMediaManager.setContext(context, []), [context]);
  return <article className="product-card" onPointerEnter={propose} onPointerLeave={clear} onFocus={propose}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) clear(); }}>
    <a className="product-image" href={productHref(product.id)} aria-label={`View ${product.name} details`}>
      <AdaptiveImage path={imagePath} optimized={quality === 'low'} alt="" width="480" height="300" loading="lazy" decoding="async" />
    </a>
    <div className="product-body">
      <span className="eyebrow">{product.category}</span>
      <h3><a href={productHref(product.id)}>{product.name} <span aria-hidden="true">↗</span></a></h3>
      <p>{product.description}</p>
      <div className="product-price"><strong>{formatPrice(product.price_inr)}</strong>
        <span className={product.in_stock ? 'stock-available' : ''}>{product.in_stock ? 'In stock' : 'Unavailable'}</span></div>
    </div>
  </article>;
}

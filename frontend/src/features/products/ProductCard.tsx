import type { ImageQuality } from '@webpulse/core';
import { API_URL } from '../../services/api';
import type { Product } from './product.types';
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
export function ProductCard({ product, quality }: { product: Product; quality: ImageQuality }) {
  const imagePath = quality === 'low' ? product.low_image : product.high_image;
  return <article className="product-card">
    <div className="product-image"><img src={`${API_URL}${imagePath}`} alt={`${product.name} illustration`} width="480" height="300" loading="lazy" /></div>
    <div className="product-body"><span className="eyebrow">{product.category}</span><h3>{product.name}</h3><p>{product.description}</p><strong>{currency.format(product.price_inr)}</strong></div>
  </article>;
}

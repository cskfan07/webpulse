import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterProducts } from '../dist-tests/features/products/catalogFilters.js';
import { selectImagePath } from '../dist-tests/features/products/mediaPolicy.js';
import { parseProductRoute, productHref } from '../dist-tests/routes/productRoute.js';

const product = { id: 'laptop', name: 'Laptop', category: 'Laptops', description: 'Portable', price_inr: 50000, in_stock: true, high_image: '/high.webp', low_image: '/low.webp' };
const unavailable = { ...product, id: 'audio', name: 'Audio', category: 'Audio', price_inr: 2000, in_stock: false };

test('price filter includes the exact limit and composes with category', () => {
  assert.deepEqual(filterProducts([product, unavailable], '', 'Laptops', 'featured', { maxPrice: 50000 }), [product]);
  assert.deepEqual(filterProducts([product, unavailable], '', '', 'featured', { maxPrice: 49999 }), [unavailable]);
});
test('availability filter is based on server inventory', () => {
  assert.deepEqual(filterProducts([product, unavailable], '', '', 'featured', { inStockOnly: true }), [product]);
  assert.deepEqual(filterProducts([product, unavailable], '', '', 'featured', { inStockOnly: true, maxPrice: 3000 }), []);
});
test('media policy chooses only the effective quality and active gallery view', () => {
  const view = { high: { path: '/detail-high.webp' }, low: { path: '/detail-low.webp' } };
  assert.equal(selectImagePath(product, 'high'), '/high.webp');
  assert.equal(selectImagePath(product, 'low'), '/low.webp');
  assert.equal(selectImagePath(product, 'high', view), '/detail-high.webp');
  assert.equal(selectImagePath(product, 'low', view), '/detail-low.webp');
});
test('product route round-trips and ignores normal page anchors or malformed ids', () => {
  assert.equal(parseProductRoute(productHref('demo laptop')), 'demo laptop');
  for (const hash of ['#catalog', '#product/', '#product/%', '#product/a%2Fb', '#product/' + 'x'.repeat(65)]) assert.equal(parseProductRoute(hash), null);
});

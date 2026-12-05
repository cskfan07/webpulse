import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterProducts, getCategories } from '../dist-tests/features/products/catalogFilters.js';

const products = [
  { id: 'laptop', name: 'PulseBook Pro', category: 'Laptops', description: 'Everyday performance', price_inr: 54999 },
  { id: 'headphones', name: 'Sonic Wireless', category: 'Audio', description: 'Comfortable wireless headphones', price_inr: 3499 },
  { id: 'keyboard', name: 'Type Mechanical', category: 'Accessories', description: 'Compact keyboard', price_inr: 2799 },
  { id: 'earbuds', name: 'Air Buds', category: 'Audio', description: 'Portable audio', price_inr: 1999 },
];
const ids = items => items.map(item => item.id);

test('categories are derived from available products, including counts', () => {
  assert.deepEqual(getCategories(products), [{ name: 'Laptops', count: 1 }, { name: 'Audio', count: 2 }, { name: 'Accessories', count: 1 }]);
  assert.deepEqual(getCategories([]), []);
});
test('search ignores case and surrounding spaces and matches description', () => {
  assert.deepEqual(ids(filterProducts(products, '  WIRELESS ', '', 'featured')), ['headphones']);
});
test('category and search filters combine without changing the source catalog', () => {
  assert.deepEqual(ids(filterProducts(products, 'portable', 'Audio', 'featured')), ['earbuds']);
  assert.deepEqual(ids(filterProducts(products, '', 'Audio', 'featured')), ['headphones', 'earbuds']);
});
test('price and name sorting work without mutating original order', () => {
  assert.deepEqual(ids(filterProducts(products, '', '', 'price-low')), ['earbuds', 'keyboard', 'headphones', 'laptop']);
  assert.deepEqual(ids(filterProducts(products, '', '', 'price-high')), ['laptop', 'headphones', 'keyboard', 'earbuds']);
  assert.deepEqual(ids(filterProducts(products, '', '', 'name')), ['earbuds', 'laptop', 'headphones', 'keyboard']);
  assert.deepEqual(ids(filterProducts(products, '', '', 'featured')), ['laptop', 'headphones', 'keyboard', 'earbuds']);
});
test('no matches and empty catalogs return empty results', () => {
  assert.deepEqual(filterProducts(products, 'not found', '', 'featured'), []);
  assert.deepEqual(filterProducts([], '', '', 'featured'), []);
});

test('server query parameters preserve criteria and encode search as data', async () => {
  const { catalogQueryParams, hasCatalogCriteria } = await import('../dist-tests/features/products/catalogFilters.js');
  const none = { query: ' ', category: '', sort: 'featured' };
  assert.equal(hasCatalogCriteria(none), false);
  assert.equal(catalogQueryParams(none).toString(), '');
  const criteria = { query: '  a&wp_encoding=gzip ', category: 'Audio', sort: 'price-low', maxPrice: 3499, inStockOnly: true };
  assert.equal(hasCatalogCriteria(criteria), true);
  const params = catalogQueryParams(criteria);
  assert.deepEqual(Object.fromEntries(params), { q: 'a&wp_encoding=gzip', category: 'Audio', sort: 'price-low', max_price: '3499', in_stock_only: 'true' });
  assert.equal(params.has('wp_encoding'), false);
});
test('name and price ties preserve featured order using explicit comparable keys', () => {
  const tied = [{ ...products[0], name: 'Zebra', price_inr: 1 }, { ...products[1], name: 'alpha', price_inr: 1 }, { ...products[2], name: 'Alpha', price_inr: 1 }];
  assert.deepEqual(ids(filterProducts(tied,'','','name')), ['headphones','keyboard','laptop']);
  assert.deepEqual(ids(filterProducts(tied,'','','price-high')), ['laptop','headphones','keyboard']);
});

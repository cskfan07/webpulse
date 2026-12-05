import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { filterProducts, getCategories } from '../dist-tests/features/products/catalogFilters.js';
import { publicCacheKind, ENTRY_LIMIT } from '../dist-tests/features/cache/cachePolicy.js';
const data = JSON.parse(readFileSync(new URL('../../backend/app/modules/products/expanded_catalog.json', import.meta.url),'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../backend/app/modules/products/media_manifest.json', import.meta.url),'utf8'));
const originals = [
  {id:'laptop',name:'PulseBook Pro',category:'Laptops',description:'14-inch everyday performance laptop',price_inr:54999,in_stock:true},
  {id:'headphones',name:'Sonic Wireless',category:'Audio',description:'Comfortable wireless over-ear headphones',price_inr:3499,in_stock:true},
  {id:'monitor',name:'Vision 27',category:'Displays',description:'27-inch productivity monitor',price_inr:12999,in_stock:true},
  {id:'keyboard',name:'Type Mechanical',category:'Accessories',description:'Compact mechanical keyboard',price_inr:2799,in_stock:true},
];
const products = [...originals,...data.products.map(p=>({...p,category:data.categories[p.category_id],in_stock:p.stock>0}))];
test('expanded local catalog exposes eight categories and respects stock/price filters',()=>{
  assert.equal(products.length,32);
  assert.equal(getCategories(products).length,8);
  assert.ok(getCategories(products).every(c=>c.count===4));
  assert.deepEqual(filterProducts(products,' orbit ','Smartphones','price-low',{maxPrice:23000,inStockOnly:true}).map(p=>p.id),['orbit-lite','orbit-plus']);
  assert.deepEqual(filterProducts(products,'PulseBook','','featured').map(p=>p.id),['laptop']);
  assert.equal(filterProducts(products,'','','featured',{inStockOnly:true}).length,30);
});
test('expanded image variants fit the public-cache entry policy',()=>{
  for(const p of products){
    assert.equal(publicCacheKind(`/api/products/${p.id}`),'catalog');
    assert.equal(manifest[p.id].length,2);
    for(const view of manifest[p.id]){
      assert.ok(view.low.bytes < view.high.bytes);
      for(const q of ['high','low']){
        assert.equal(publicCacheKind(view[q].path),'media');
        assert.ok(view[q].bytes>0 && view[q].bytes<=ENTRY_LIMIT);
      }
    }
  }
});

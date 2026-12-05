import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicCacheKind, isFresh, retainedEntries, CACHE_LIMIT, ENTRY_LIMIT, MAX_ENTRIES, CATALOG_TTL, MEDIA_TTL } from '../dist-tests/features/cache/cachePolicy.js';
const now = 1_000_000_000;
const record = (key, kind = 'catalog', bytes = 100, savedAt = now) => ({ key, kind, bytes, savedAt, value: {} });
test('persistent cache accepts exact public catalog and media paths only', () => {
  assert.equal(publicCacheKind('/api/products'), 'catalog');
  assert.equal(publicCacheKind('/api/products/laptop'), 'catalog');
  assert.equal(publicCacheKind('/media/laptop-detail-low.webp'), 'media');
  for (const path of ['/api/account','/api/orders','/api/cart','/api/network/ping','/api/products?q=private','/api/products/../account','/media/file.webp','https://other.example/api/products','/media/laptop-high.webp?x=1']) assert.equal(publicCacheKind(path), null);
});
test('catalog and media freshness retain original timestamps and reject future times', () => {
  assert.equal(isFresh(record('a','catalog',100,now-CATALOG_TTL),now),true);
  assert.equal(isFresh(record('a','catalog',100,now-CATALOG_TTL-1),now),false);
  assert.equal(isFresh(record('b','media',100,now-MEDIA_TTL),now),true);
  assert.equal(isFresh(record('b','media',100,now-MEDIA_TTL-1),now),false);
  assert.equal(isFresh(record('c','catalog',100,now+1),now),false);
});
test('persistent cache prunes expired and oversized entries and retains newest within byte budget', () => {
  const entries = Array.from({length:12},(_,i)=>record(String(i),'media',ENTRY_LIMIT,now-i));
  entries.push(record('invalid','media',ENTRY_LIMIT+1),record('expired','catalog',100,now-CATALOG_TTL-1));
  const kept = retainedEntries(entries,now);
  assert.equal(kept.reduce((sum,e)=>sum+e.bytes,0),CACHE_LIMIT);
  assert.deepEqual(kept.map(e=>e.key),['0','1','2','3','4','5','6','7']);
});
test('small entries obey entry-count bound and input remains unchanged', () => {
  const entries = Array.from({length:100},(_,i)=>record(String(i),'catalog',1,now-i)).reverse();
  const kept=retainedEntries(entries,now); assert.equal(kept.length,MAX_ENTRIES); assert.equal(kept[0].key,'0'); assert.equal(entries[0].key,'99');
});

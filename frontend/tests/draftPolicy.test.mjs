import test from 'node:test';
import assert from 'node:assert/strict';
import { bagEditBlockReason, editDraft, previewCart, isDraftExpired, MAX_DRAFT_AGE } from '../dist-tests/features/recovery/draftPolicy.js';
const edit = (id, q) => ({ product_id: id, quantity: q });
const now = 1700000000000;
const create = () => editDraft(null, 1, 3, edit('laptop', 2), 'uuid', now);
test('absolute edits coalesce, retain operation identity and base version', () => {
  const first = create(); const second = editDraft(first, 1, 3, edit('laptop', 4), 'new', now+1);
  assert.deepEqual(second.edits, [edit('laptop',4)]); assert.equal(second.operation_id,'uuid'); assert.equal(second.revision,2); assert.equal(second.version,3);
  assert.deepEqual(first.edits,[edit('laptop',2)]);
});
test('rejects cross-account, changed version, frozen and conflict edits', () => {
  const d = create();
  for (const [draft,id,v] of [[d,2,3],[d,1,4],[{...d,phase:'frozen'},1,3],[{...d,phase:'conflict'},1,3]]) assert.throws(()=>editDraft(draft,id,v,edit('laptop',1),'new',now));
  assert.throws(()=>editDraft(null,1,0,edit('laptop',26),'new',now));
});
test('expired and future drafts cannot be modified', () => {
  const d = create(); assert.equal(isDraftExpired(d,now+MAX_DRAFT_AGE),true); assert.equal(isDraftExpired(d,now-1),true);
  assert.throws(()=>editDraft(d,1,3,edit('laptop',1),'new',now+MAX_DRAFT_AGE));
});
test('preview calculates quantities without altering authoritative bag', () => {
  const line = {product_id:'laptop',name:'Laptop',quantity:1,unit_price_inr:100,available:true}; const base = {version:3,items:[line],total_inr:100};
  const d = editDraft(create(),1,3,edit('audio',1),'new',now);
  assert.equal(previewCart(base,d,[{...line,product_id:'audio'}]).total_inr,300);
  assert.equal(base.items[0].quantity,1); assert.equal(previewCart(base,{...d,version:4}),base); assert.equal(previewCart(base,{...d,phase:'conflict'}),base);
  assert.equal(previewCart(base,editDraft(create(),1,3,edit('laptop',0),'new',now)).items.length,0);
});

const bagBase = { version: 3, items: [], total_inr: 0 };
const bagState = { verified: true, unavailable: false, enabled: true, ready: true, storageFailed: false, busy: false, reading: false, base: bagBase, draft: null };
const reason = overrides => bagEditBlockReason({...bagState, ...overrides}, now);
test('offline bag edit admission requires optimization, a verified historical base and local storage', () => {
  assert.equal(reason({verified:false, unavailable:true}), '');
  assert.match(reason({verified:false, unavailable:true, enabled:false}), /Reconnect/);
  assert.match(reason({verified:false, unavailable:true, base:null}), /prepare your bag/);
  assert.match(reason({verified:false, unavailable:true, ready:false, storageFailed:true}), /Local storage unavailable/);
  assert.match(reason({verified:false, unavailable:false}), /Verifying/);
  assert.equal(reason({enabled:false, ready:false, base:null}), '');
  assert.match(reason({reading:true}), /Preparing your bag/);
});
test('bag edit admission blocks paused, frozen, stale and conflicted drafts', () => {
  const draft = create();
  assert.equal(reason({draft}), '');
  assert.match(reason({draft, enabled:false}), /discard pending/);
  assert.match(reason({draft:{...draft, phase:'frozen'}}), /synchronization/);
  assert.match(reason({draft:{...draft, phase:'conflict'}}), /Review/);
  assert.match(reason({draft, base:{...bagBase,version:4}}), /Review/);
  assert.match(reason({draft:{...draft,createdAt:now-MAX_DRAFT_AGE}}), /expired/);
});

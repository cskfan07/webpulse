import type { CartDraft } from './draftPolicy';
const STORE = 'cart-intents';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('webpulse-cart-intents-v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'customer_id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(new Error('Draft storage unavailable'));
  });
}
export async function loadDraft(customerId: number): Promise<CartDraft | null> {
  const db = await open();
  try { return await new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(customerId);
    req.onsuccess = () => resolve(req.result ?? null); req.onerror = () => reject(req.error);
  }); } finally { db.close(); }
}
/** Atomic comparison protects against another tab editing or sending the same draft. */
export async function replaceDraft(customerId: number, expected: CartDraft | null, next: CartDraft | null): Promise<void> {
  if ((expected && expected.customer_id !== customerId) || (next && next.customer_id !== customerId)) throw new Error('Draft account mismatch');
  const db = await open();
  try { await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE);
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(new Error('Draft changed in another tab or storage failed. Refresh your bag.'));
    const req = store.get(customerId);
    req.onsuccess = () => {
      const actual = req.result as CartDraft | undefined;
      if (actual ? !expected || actual.operation_id !== expected.operation_id || actual.revision !== expected.revision : expected !== null) { tx.abort(); return; }
      if (next) store.put(next); else store.delete(customerId);
    };
  }); } finally { db.close(); }
}

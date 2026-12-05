import type { Cart, CartLine } from '../shopping/shoppingApi';

export type CartEdit = { product_id: string; quantity: number };
export interface CartDraft {
  customer_id: number; operation_id: string; version: number; edits: CartEdit[];
  revision: number; phase: 'pending' | 'frozen' | 'conflict'; createdAt: number;
}
export const MAX_DRAFT_AGE = 24 * 60 * 60 * 1000;
export function isDraftExpired(draft: CartDraft, now: number): boolean {
  return now < draft.createdAt || now - draft.createdAt >= MAX_DRAFT_AGE;
}
export function editDraft(draft: CartDraft | null, customerId: number, version: number, edit: CartEdit, operationId: string, now: number): CartDraft {
  if (!Number.isSafeInteger(customerId) || customerId <= 0 || !Number.isSafeInteger(version) || version < 0 || !/^[a-zA-Z0-9_-]{1,64}$/.test(edit.product_id) || !Number.isInteger(edit.quantity) || edit.quantity < 0 || edit.quantity > 25) throw new Error('Invalid bag edit');
  if (draft && (draft.customer_id !== customerId || draft.version !== version || draft.phase !== 'pending' || isDraftExpired(draft, now))) throw new Error('Resolve the existing draft before editing');
  const edits = [...(draft?.edits ?? []).filter(item => item.product_id !== edit.product_id), edit];
  if (edits.length > 50) throw new Error('Draft item limit reached');
  return { customer_id: customerId, operation_id: draft?.operation_id ?? operationId, version, edits, revision: (draft?.revision ?? 0) + 1, phase: 'pending', createdAt: draft?.createdAt ?? now };
}
/** Only the explicit quantity intents are persisted. Product and price snapshots stay in memory. */
export function previewCart(base: Cart, draft: CartDraft | null, known: readonly CartLine[] = []): Cart {
  if (!draft || draft.version !== base.version || draft.phase === 'conflict') return base;
  const lines = new Map(base.items.map(item => [item.product_id, item]));
  for (const edit of draft.edits) {
    if (!edit.quantity) { lines.delete(edit.product_id); continue; }
    const item = lines.get(edit.product_id) ?? known.find(item => item.product_id === edit.product_id);
    if (item) lines.set(edit.product_id, { ...item, quantity: edit.quantity });
  }
  const items = [...lines.values()];
  return { version: base.version, items, total_inr: items.reduce((sum, item) => sum + item.quantity * item.unit_price_inr, 0) };
}

/** One source of truth for bag edit admission and concise UI feedback. */
export function bagEditBlockReason(state: {
  verified: boolean; unavailable: boolean; enabled: boolean; ready: boolean;
  storageFailed: boolean; busy: boolean; reading: boolean; base: Cart | null; draft: CartDraft | null;
}, now: number): string {
  if (!state.enabled && state.unavailable) return 'Reconnect to add to your bag.';
  if (state.draft && !state.enabled) return 'Enable optimization or discard pending bag changes.';
  if (state.draft && isDraftExpired(state.draft, now)) return 'Bag draft expired. Review your bag.';
  if (state.draft?.phase === 'conflict' || (state.draft && state.base && state.draft.version !== state.base.version)) return 'Review pending bag changes.';
  if (state.busy || state.draft?.phase === 'frozen') return 'Bag synchronization in progress. Check your bag.';
  if (state.reading) return 'Preparing your bag…';
  if (!state.verified && !(state.enabled && state.unavailable)) return 'Verifying your account…';
  if (state.enabled && !state.ready) return state.storageFailed ? 'Local storage unavailable. Turn optimization off to shop online.' : 'Preparing local bag storage…';
  if ((state.unavailable || state.draft) && !state.base) return 'Connect once to prepare your bag.';
  return '';
}

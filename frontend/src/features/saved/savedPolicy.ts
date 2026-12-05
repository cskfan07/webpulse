export type SavedState = { version: number; product_ids: string[]; names: Record<string, string> };
export type SavedEdit = { product_id: string; saved: boolean };
export type SavedDraft = { customer_id: number; operation_id: string; revision: number; version: number; createdAt: number; phase: 'pending' | 'frozen' | 'conflict'; edits: SavedEdit[] };
export const SAVED_MAX_AGE = 24 * 60 * 60 * 1000;
export const expired = (draft: SavedDraft, now: number) => now < draft.createdAt || now - draft.createdAt >= SAVED_MAX_AGE;
export function editSaved(draft: SavedDraft | null, customerId: number, version: number, edit: SavedEdit, operationId: string, now: number): SavedDraft {
  if (!Number.isSafeInteger(customerId) || customerId <= 0 || !Number.isSafeInteger(version) || version < 0 || !/^[a-zA-Z0-9_-]{1,64}$/.test(edit.product_id) || typeof edit.saved !== 'boolean') throw new Error('Invalid saved-product edit');
  if (draft && (draft.customer_id !== customerId || draft.version !== version || draft.phase !== 'pending' || expired(draft, now))) throw new Error('Resolve the existing saved-product draft first.');
  const edits = [...(draft?.edits ?? []).filter(item => item.product_id !== edit.product_id), edit];
  if (edits.length > 50) throw new Error('Pending edit limit reached.');
  return { customer_id: customerId, operation_id: draft?.operation_id ?? operationId, revision: (draft?.revision ?? 0) + 1, version, createdAt: draft?.createdAt ?? now, phase: 'pending', edits };
}
export function previewSaved(base: SavedState, draft: SavedDraft | null): string[] {
  const ids = new Set(base.product_ids);
  if (draft && base.version === draft.version && draft.phase !== 'conflict') for (const edit of draft.edits) { if (edit.saved) ids.add(edit.product_id); else ids.delete(edit.product_id); }
  return [...ids].sort();
}

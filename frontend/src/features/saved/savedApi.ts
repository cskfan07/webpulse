import { AccountError } from '../account/accountApi';
import type { SavedState, SavedEdit } from './savedPolicy';
async function request(customerId: number, body?: { version: number; edits: SavedEdit[] }): Promise<SavedState> {
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`/api/account/saved-products?expected_customer_id=${customerId}`, {
      method: body ? 'PUT' : 'GET', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-WebPulse-Action': 'account' },
      body: body ? JSON.stringify({ customer_id: customerId, ...body }) : undefined,
    });
    if (!response.ok) { const error = await response.json().catch(() => ({})); throw new AccountError(response.status, typeof error.detail === 'string' ? error.detail : 'Saved products unavailable'); }
    return await response.json() as SavedState;
  } finally { clearTimeout(timer); }
}
export const savedApi = { read: (id: number) => request(id), write: (id: number, version: number, edits: SavedEdit[]) => request(id, { version, edits }) };

import type { CartDraft } from '../recovery/draftPolicy';
import type { AddressInput } from '../account/accountApi';

export interface CartLine {
  product_id: string;
  name: string;
  quantity: number;
  unit_price_inr: number;
  available: boolean;
}
export interface Cart { version: number; items: CartLine[]; total_inr: number }
export interface OrderLine { product_id: string; quantity: number; unit_price_inr: number }
export interface Order { id: number; status: string; payment_method: string; payment_status: string; cancellation_reason: string | null; total_inr: number; items: OrderLine[]; delivery_address: AddressInput | null }
export interface CheckoutInput { payment_method: 'cod'; cart_version: number; expected_total_inr: number; address_id: number; idempotency_key: string }

export class ShoppingError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method, signal, credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-WebPulse-Action': 'account' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ShoppingError(response.status, typeof error.detail === 'string' ? error.detail : 'Unable to complete this request.');
  }
  return response.json() as Promise<T>;
}

export const shoppingApi = {
  cart: (customerId?: number, signal?: AbortSignal) => request<Cart>(`cart${customerId === undefined ? '' : `?customer_id=${customerId}`}`, 'GET', undefined, signal),
  recover: (draft: CartDraft, signal: AbortSignal) => request<Cart>('cart/recover', 'POST', { customer_id: draft.customer_id, operation_id: draft.operation_id, version: draft.version, edits: draft.edits }, signal),
  change: (product_id: string, quantity: number, version: number, customer_id?: number) => request<Cart>('cart/items', 'PUT', { product_id, quantity, version, customer_id }),
  checkout: (data: CheckoutInput, customerId?: number) => request<Order>(`orders${customerId === undefined ? '' : `?expected_customer_id=${customerId}`}`, 'POST', data),
  orders: (customerId?: number) => request<Order[]>(`orders${customerId === undefined ? '' : `?expected_customer_id=${customerId}`}`),
};

export function shoppingMessage(error: unknown): string {
  return error instanceof ShoppingError ? error.message : 'Connection unavailable. Reconnect and check your cart or orders.';
}

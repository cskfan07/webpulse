export type SecurityConfig = { enabled: boolean; site_key: string | null };
export type Challenge = { challenge_id: string; purpose: "register" | "login" | "reset"; expires_in: number };
export type Customer = { id: number; email: string; display_name: string };
export type AddressInput = { recipient: string; street: string; city: string; postal_code: string };
export type Address = AddressInput & { id: number };

export type AccountAction = { kind: 'profile'; display_name: string; expected_name: string } | { kind: 'add_address'; address: AddressInput } | { kind: 'remove_address'; address_id: number; expected_address: AddressInput };
export type AccountActionResult = { customer: Customer; addresses: Address[] };
export class AccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function request<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/account${path}`, {
    method, signal, credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-WebPulse-Action': 'account' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new AccountError(response.status, typeof error.detail === 'string' ? error.detail : 'Check your information and try again.');
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

const expected = (id?: number) => id === undefined ? '' : `?expected_customer_id=${id}`;
export const accountApi = {
  action: (id: number, operation_id: string, action: AccountAction, signal?: AbortSignal) => request<AccountActionResult>('/actions', 'POST', { customer_id: id, operation_id, action }, signal),
  me: (signal?: AbortSignal) => request<Customer>('/me', 'GET', undefined, signal),
  security: () => request<SecurityConfig>('/security-config'),
  login: (email: string, password: string, bot_token?: string) => request<Customer | Challenge>('/login', 'POST', { email, password, bot_token }),
  register: (display_name: string, email: string, password: string, bot_token?: string) => request<Customer | Challenge>('/register', 'POST', { display_name, email, password, bot_token }),
  reset: (email: string, bot_token: string) => request<Challenge>('/reset', 'POST', { email, bot_token }),
  verify: (challenge_id: string, code: string, new_password?: string) => request<Customer | { reset: true }>('/verify', 'POST', { challenge_id, code, new_password }),
  revokeOthers: (id: number) => request<void>(`/sessions/revoke-others${expected(id)}`, 'POST'),
  logout: (id?: number) => request<void>(`/logout${expected(id)}`, 'POST'),
  update: (display_name: string, id?: number) => request<Customer>(`/me${expected(id)}`, 'PATCH', { display_name }),
  addresses: (id?: number) => request<Address[]>(`/addresses${expected(id)}`),
  addAddress: (address: AddressInput, id?: number) => request<Address>(`/addresses${expected(id)}`, 'POST', address),
  removeAddress: (id: number, customerId?: number) => request<void>(`/addresses/${id}${expected(customerId)}`, 'DELETE'),
};

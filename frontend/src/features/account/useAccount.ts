import { useCallback, useEffect, useRef, useState } from 'react';
import { accountApi, AccountError, type Customer } from './accountApi';

// Private snapshots are same-tab memory only and never proof of authentication.
const RETAIN_MS = 15 * 60 * 1000;
export function useAccount(endpointReachable: boolean | undefined) {
  const [customer, storeCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState('');
  const current = useRef<Customer | null>(null);
  const generation = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  const settings = useRef({ endpointReachable }); settings.current = { endpointReachable };
  const setCustomer = useCallback((value: Customer | null, expectedId?: number) => {
    if (expectedId !== undefined && current.current?.id !== expectedId) return;
    generation.current++; inFlight.current?.abort(); inFlight.current = null;
    current.current = value; storeCustomer(value); setVerified(Boolean(value) && navigator.onLine && settings.current.endpointReachable !== false); setError(''); setLoading(false);
  }, []);
  // A mutation response updates display data, not session verification.
  const updateProfile = useCallback((value: Customer) => {
    if (current.current?.id !== value.id) return;
    current.current = value; storeCustomer(value);
  }, []);
  const unavailable = useCallback(() => {
    generation.current++; inFlight.current?.abort(); inFlight.current = null;
    setVerified(false); setLoading(false);
    setError('Account service unavailable. Try again when connected.');
  }, []);
  const refresh = useCallback(async () => {
    if (!navigator.onLine || settings.current.endpointReachable === false) { unavailable(); return; }
    if (inFlight.current) return;
    const controller = new AbortController(); inFlight.current = controller;
    const epoch = ++generation.current; setLoading(true); setVerified(false); setError('');
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const result = await accountApi.me(controller.signal);
      if (generation.current === epoch) { current.current = result; storeCustomer(result); setVerified(true); }
    } catch (err) {
      if (generation.current !== epoch) return;
      if (err instanceof AccountError && [401, 403].includes(err.status)) { current.current = null; storeCustomer(null); }
      else { setError('Account service unavailable. Try again when connected.'); }
    } finally { clearTimeout(timer); if (generation.current === epoch) { inFlight.current = null; setLoading(false); } }
  }, [unavailable]);
  useEffect(() => {
    void refresh();
    const online = () => { void refresh(); };
    window.addEventListener('online', online); window.addEventListener('offline', unavailable);
    return () => { generation.current++; inFlight.current?.abort(); inFlight.current = null; window.removeEventListener('online', online); window.removeEventListener('offline', unavailable); };
  }, [refresh, unavailable]);
  const previousReachable = useRef(endpointReachable);
  useEffect(() => {
    const old = previousReachable.current; previousReachable.current = endpointReachable;
    if (endpointReachable === false) unavailable();
    else if (endpointReachable === true && old === false) void refresh();
  }, [endpointReachable, refresh, unavailable]);
  useEffect(() => {
    if (verified || !customer) return;
    const timer = setTimeout(() => { current.current = null; storeCustomer(null); }, RETAIN_MS);
    return () => clearTimeout(timer);
  }, [verified, customer?.id]);
  // Browser focus can reveal a session switched in another tab. Do not retain
  // a failed verification as permission to submit private writes.
  useEffect(() => {
    const focus = () => { if (navigator.onLine && settings.current.endpointReachable !== false) void refresh(); };
    window.addEventListener('focus', focus);
    return () => window.removeEventListener('focus', focus);
  }, [refresh]);
  return { customer, setCustomer, updateProfile, loading, error, refresh, verified: verified && endpointReachable !== false && navigator.onLine };
}

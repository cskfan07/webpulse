import { useEffect, useRef, useState } from 'react';
import { accountApi, AccountError, type AccountAction, type AccountActionResult } from './accountApi';
import { canQueueAccountAction, canReplayAccountAction, type ActionGate } from './accountActionPolicy';

type Pending = { id: string; action: AccountAction; deferred: boolean };
// One private intent per form, memory only. Same operation identity is reused
// for uncertain responses; no new intent may overwrite an in-flight action.
export function useAccountAction(customerId: number, gate: ActionGate, onResult: (result: AccountActionResult) => void) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const lock = useRef(false); const alive = useRef(true); const attempted = useRef('');
  const latest = useRef({ gate, onResult }); latest.current = { gate, onResult };
  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; inFlight.current?.abort(); }; }, []);
  async function send(intent: Pending) {
    if (lock.current || !latest.current.gate.verified) return;
    lock.current = true; setBusy(true); setError('');
    const controller = new AbortController(); inFlight.current = controller;
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const result = await accountApi.action(customerId, intent.id, intent.action, controller.signal);
      if (alive.current) { latest.current.onResult(result); setPending(null); setConflict(false); }
    } catch (err) {
      if (alive.current) {
        setConflict(err instanceof AccountError && [404, 409, 422].includes(err.status));
        setError(err instanceof AccountError ? err.message : 'Sync not confirmed. Retry when connected.');
      }
    } finally { clearTimeout(timer); inFlight.current = null; lock.current = false; if (alive.current) setBusy(false); }
  }
  function submit(action: AccountAction) {
    if (pending || lock.current || !canQueueAccountAction(gate)) return;
    const intent = { id: crypto.randomUUID(), action, deferred: !gate.verified };
    setPending(intent); setError(''); setConflict(false);
    if (gate.verified) { attempted.current = intent.id; void send(intent); }
  }
  useEffect(() => {
    if (!gate.verified) { attempted.current = ''; return; }
    if (!pending || busy || conflict || error || !pending.deferred || !canReplayAccountAction(gate, false) || attempted.current === pending.id) return;
    attempted.current = pending.id; void send(pending);
  }, [pending, busy, conflict, error, gate.verified, gate.enabled, gate.automatic]);
  return { pending, busy, error, conflict, paused: Boolean(pending?.deferred && !gate.enabled), canSubmit: !pending && !busy && canQueueAccountAction(gate),
    submit, retry: () => { if (pending && !conflict && canReplayAccountAction(gate, true) && (!pending.deferred || gate.enabled)) void send(pending); },
    discard: () => { if (!lock.current) { setPending(null); setError(''); setConflict(false); } },
    canRetry: Boolean(pending && !busy && !conflict && gate.verified && (!pending.deferred || gate.enabled)) };
}

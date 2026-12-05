import { useEffect, useRef, useState, type FormEvent } from 'react';
import { accountApi, type Address, type AddressInput } from './accountApi';
import { useAccountAction } from './useAccountAction';
import { AccountActionStatus } from './AccountActionStatus';
import type { ActionGate } from './accountActionPolicy';

const emptyAddress: AddressInput = { recipient: '', street: '', city: '', postal_code: '' };
export function AddressBook({ customerId, gate, visible }: { customerId: number; gate: ActionGate; visible: boolean }) {
  const { verified } = gate;
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [draft, setDraft] = useState(emptyAddress);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const revision = useRef(0);
  const action = useAccountAction(customerId, gate, result => { revision.current++; setAddresses(result.addresses); setLoaded(true); setLoading(false); setDraft(emptyAddress); setError(''); });
  useEffect(() => {
    if (!verified || !visible) { setLoading(false); return; }
    let active = true; const epoch = revision.current; setLoading(true); setError('');
    accountApi.addresses(customerId).then(data => { if (active && revision.current === epoch) { setAddresses(data); setLoaded(true); } }).catch(() => { if (active && revision.current === epoch) setError('Unable to refresh addresses.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [verified, visible, customerId]);
  const pending = action.pending?.action;
  const canEdit = action.canSubmit && (!verified || !loading);
  function add(event: FormEvent) {
    event.preventDefault(); if (!canEdit) return;
    const address = { recipient: draft.recipient.trim(), street: draft.street.trim(), city: draft.city.trim(), postal_code: draft.postal_code.trim() };
    if (Object.values(address).some(v => !v)) { setError('Complete all address fields.'); return; }
    setError(''); action.submit({ kind: 'add_address', address });
  }
  return <section className="account-section"><h2>Saved addresses</h2>
    {!verified ? !loaded && <p className="muted">Addresses were not loaded before disconnecting.</p> : loading ? <p className="muted">Loading addresses…</p> : !addresses.length && !error && <p className="muted">No saved addresses yet.</p>}
    {addresses.filter(a => !(pending?.kind === 'remove_address' && pending.address_id === a.id)).map(address => <div className="address-row" key={address.id}><div><strong>{address.recipient}</strong><p>{address.street}, {address.city} {address.postal_code}</p></div><button type="button" className="text-link" disabled={!canEdit} onClick={() => action.submit({ kind: 'remove_address', address_id: address.id, expected_address: { recipient: address.recipient, street: address.street, city: address.city, postal_code: address.postal_code } })}>Remove</button></div>)}
    {pending?.kind === 'add_address' && <div className="address-row"><div><strong>{pending.address.recipient}</strong><p>{pending.address.street}, {pending.address.city} {pending.address.postal_code}</p></div><small>Local draft</small></div>}
    <AccountActionStatus action={action}/>
    <form className="account-form" onSubmit={add}>
      {([{key:'recipient',label:'Recipient',max:120},{key:'street',label:'Street address',max:240},{key:'city',label:'City',max:100},{key:'postal_code',label:'Postal code',max:20}] as const).map(field => <label key={field.key}>{field.label}<input required disabled={!canEdit} maxLength={field.max} value={draft[field.key]} onChange={e => setDraft(old => ({ ...old, [field.key]: e.target.value }))}/></label>)}
      {error && <p className="account-error" role="alert">{error}</p>}
      <button className="account-primary" disabled={!canEdit}>Save address</button>
    </form>
  </section>;
}

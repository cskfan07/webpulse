import { useEffect, useState, type FormEvent } from 'react';
import { accountApi, type Customer } from './accountApi';
import { SignInForm } from './SignInForm';
import { AddressBook } from './AddressBook';
import { useAccountAction } from './useAccountAction';
import { AccountActionStatus } from './AccountActionStatus';
import type { ActionGate } from './accountActionPolicy';
import type { useAccount } from './useAccount';

function Profile({ customer, onChange, onProfile, gate, visible }: { customer: Customer; onChange: (customer: Customer | null) => void; onProfile: (customer: Customer) => void; gate: ActionGate; visible: boolean }) {
  const { verified } = gate;
  const [name, setName] = useState(customer.display_name);
  useEffect(() => { setName(customer.display_name); }, [customer.display_name]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const action = useAccountAction(customer.id, gate, result => { onProfile(result.customer); setName(result.customer.display_name); setMessage('Profile saved.'); });
  function save(event: FormEvent) {
    event.preventDefault(); if (!action.canSubmit || !name.trim()) return;
    setMessage(''); action.submit({ kind: 'profile', display_name: name.trim(), expected_name: customer.display_name });
  }
  async function logout() {
    if (!verified) return;
    setBusy(true); setMessage('');
    try { await accountApi.logout(customer.id); onChange(null); }
    catch { setMessage('Sign-out could not be confirmed. Reconnect and try again.'); }
    finally { setBusy(false); }
  }
  async function revokeOthers() {
    if (!verified || !window.confirm("Sign out all other devices?")) return;
    setBusy(true);
    try { await accountApi.revokeOthers(customer.id); setMessage("Other sessions signed out."); }
    catch { setMessage("Could not revoke sessions. Try again online."); }
    finally { setBusy(false); }
  }
  return <><div className="account-heading"><div><span className="eyebrow">Account</span><h1>Your details</h1></div><button className="secondary-button" disabled={busy || !verified} onClick={() => void logout()}>Sign out</button></div>
    <div className="account-columns"><section className="account-section"><h2>Profile</h2><form className="account-form" onSubmit={save}><label>Name<input required maxLength={120} readOnly={!action.canSubmit || busy} value={name} onChange={e => setName(e.target.value)}/></label><label>Email address<input readOnly value={customer.email}/></label><button className="account-primary" disabled={busy || !action.canSubmit}>Save changes</button>{message && <p role="status">{message}</p>}</form><AccountActionStatus action={action}/><button className="secondary-button" disabled={busy || !verified} onClick={() => void revokeOthers()}>Sign out other devices</button></section><AddressBook customerId={customer.id} gate={gate} visible={visible} /></div></>;
}

export function AccountPage({ account, enabled, automatic, visible = true }: { account: ReturnType<typeof useAccount>; visible?: boolean; enabled: boolean; automatic: boolean }) {
  // Keep the anonymous form mounted across transient session checks (including
  // window focus after reading an OTP email). Only a real customer transition
  // should discard the in-memory challenge. No credentials enter storage.
  return <section id="account" className="account-page" tabIndex={-1}>
    <a className="text-link" href="#catalog">← Back to collection</a>
    {account.customer ? <>{!account.verified && <div className="catalog-refresh-notice" role="status">Previously verified account · Offline <button className="text-link" onClick={() => void account.refresh()}>Verify session</button></div>}<Profile key={account.customer.id} customer={account.customer} onChange={value => account.setCustomer(value, account.customer!.id)} onProfile={account.updateProfile} gate={{ verified: account.verified, enabled, automatic }} visible={visible}/></> : <>
      {account.loading ? <p role="status">Checking your account…</p> : account.error ? <div role="alert"><p>{account.error}</p><button className="secondary-button" onClick={() => void account.refresh()}>Retry</button></div> : null}
      <div hidden={account.loading || Boolean(account.error)}>
        <div className="account-signin"><SignInForm onSuccess={account.setCustomer}/><aside><span className="eyebrow">PulseStore / Personal</span><h2>Make it yours.</h2><p>One place for your details and saved delivery addresses.</p></aside></div>
      </div>
    </>}

  </section>;
}

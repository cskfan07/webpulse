import { useState, type FormEvent } from 'react';
import { accountApi, type Customer } from './accountApi';

export function SignInForm({ onSuccess }: { onSuccess: (customer: Customer) => void }) {
  const [register, setRegister] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      onSuccess(await (register ? accountApi.register(name, email, password) : accountApi.login(email, password)));
      setPassword('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to connect'); }
    finally { setBusy(false); }
  }
  return <form className="account-form" onSubmit={submit}>
    <span className="eyebrow">Your PulseStore</span>
    <h1>{register ? 'Create an account' : 'Welcome back.'}</h1>
    <p className="muted">{register ? 'Keep your shopping and delivery details in one place.' : 'Sign in to manage your account.'}</p>
    {register && <label>Full name<input autoComplete="name" required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>}
    <label>Email address<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
    <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /></label>
    {register && <p className="muted">Use at least 12 characters.</p>}
    {error && <p className="account-error" role="alert">{error}</p>}
    <button className="account-primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
    <button type="button" className="text-link" disabled={busy} onClick={() => { setRegister(!register); setError(''); setPassword(''); }}>{register ? 'Already registered? Sign in' : 'New here? Create an account'}</button>
  </form>;
}

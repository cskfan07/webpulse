import { useEffect, useState, type FormEvent } from 'react';
import { accountApi, type Customer, type Challenge, type SecurityConfig } from './accountApi';
import { TurnstileCheck } from './TurnstileCheck';

export function SignInForm({ onSuccess }: { onSuccess: (customer: Customer) => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const register = mode === 'register', reset = mode === 'reset';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [config, setConfig] = useState<SecurityConfig | null>(null);
  const [configError, setConfigError] = useState(false);
  const [configAttempt, setConfigAttempt] = useState(0);
  const [token, setToken] = useState('');
  const [widgetKey, setWidgetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true; setConfigError(false);
    void accountApi.security().then(value => { if (active) setConfig(value); }).catch(() => { if (active) setConfigError(true); });
    return () => { active = false; };
  }, [configAttempt]);
  function changeMode(next: typeof mode) {
    setMode(next); setChallenge(null); setCode(''); setPassword(''); setError(''); setNotice(''); setToken(''); setWidgetKey(n => n + 1);
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy || !config || (!challenge && config.enabled && !token)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (challenge) {
        const result = await accountApi.verify(challenge.challenge_id, code, reset ? password : undefined);
        if ('reset' in result) { changeMode('login'); setNotice('Password updated. Sign in with your new password.'); }
        else onSuccess(result);
        setPassword(''); setCode('');
      } else {
        const result = reset ? await accountApi.reset(email, token) : register ? await accountApi.register(name, email, password, token || undefined) : await accountApi.login(email, password, token || undefined);
        setPassword('');
        if ('challenge_id' in result) setChallenge(result); else onSuccess(result);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to connect'); }
    finally { setBusy(false); setToken(''); setWidgetKey(n => n + 1); }
  }
  return <form className="account-form" onSubmit={submit}>
    <span className="eyebrow">Your PulseStore</span>
    <h1>{challenge ? 'Check your email.' : reset ? 'Reset password' : register ? 'Create an account' : 'Welcome back.'}</h1>
    {challenge ? <>
      <p className="muted">If eligible, a six-digit code has been sent to {email}. It expires in 5 minutes.</p>
      <label>Verification code<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required maxLength={6} value={code} onChange={e => setCode(e.target.value)} /></label>
      {reset && <label>New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={e => setPassword(e.target.value)}/></label>}
      <button type="button" className="text-link" disabled={busy} onClick={() => changeMode(mode)}>Start again / request a new code</button>
    </> : <>
      <p className="muted">{reset ? 'Recover access using your email.' : register ? 'Keep your shopping and delivery details in one place.' : 'Sign in to manage your account.'}</p>
      {register && <label>Full name<input autoComplete="name" required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>}
      <label>Email address<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
      {!reset && <label>Password<input type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 12 : 1} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /></label>}
      {register && <p className="muted">Use at least 12 characters.</p>}
      {config?.enabled && config.site_key && <TurnstileCheck key={widgetKey} siteKey={config.site_key} onToken={setToken}/>}
      {configError && <p className="account-error">Security service unavailable. <button type="button" className="text-link" onClick={() => setConfigAttempt(n => n+1)}>Retry</button></p>}
    </>}
    {notice && <p role="status">{notice}</p>}{error && <p className="account-error" role="alert">{error}</p>}
    <button className="account-primary" disabled={busy || !config || (!challenge && config.enabled && !token)}>{busy ? 'Please wait…' : challenge ? 'Verify code' : reset ? 'Send verification code' : register ? 'Create account' : 'Sign in'}</button>
    {!challenge && <><button type="button" className="text-link" disabled={busy} onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'New here? Create an account' : 'Already registered? Sign in'}</button>
    {config?.enabled && mode === 'login' && <button type="button" className="text-link" disabled={busy} onClick={() => changeMode('reset')}>Forgot password?</button>}</>}
  </form>;
}

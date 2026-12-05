import { useEffect, useRef, useState } from 'react';

type Widget = { render: (element: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
const getWidget = () => (window as Window & { turnstile?: Widget }).turnstile;
let loading: Promise<Widget> | undefined;
function loadWidget(): Promise<Widget> {
  const existing = getWidget();
  if (existing) return Promise.resolve(existing);
  if (!loading) loading = new Promise<Widget>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    const timer = window.setTimeout(() => fail(), 15000);
    function fail() { window.clearTimeout(timer); script.remove(); reject(new Error('Security check could not load.')); }
    script.onerror = fail;
    script.onload = () => {
      window.clearTimeout(timer);
      const widget = getWidget();
      if (widget) resolve(widget); else fail();
    };
    document.head.appendChild(script);
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}
export function TurnstileCheck({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true, id: string | undefined, widget: Widget | undefined;
    onToken(''); setFailed(false);
    void loadWidget().then(api => {
      if (!active || !container.current) return;
      widget = api;
      id = api.render(container.current, { sitekey: siteKey, action: 'account', size: 'flexible',
        callback: (token: string) => { if (active) onToken(token); },
        'expired-callback': () => { if (active) onToken(''); },
        'error-callback': () => { if (active) { onToken(''); setFailed(true); } },
      });
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (widget && id !== undefined) widget.remove(id); };
  }, [siteKey, onToken, attempt]);
  return <div><div ref={container}/>{failed && <p className="account-error">Security check unavailable. <button type="button" className="text-link" onClick={() => setAttempt(n => n + 1)}>Retry</button></p>}</div>;
}

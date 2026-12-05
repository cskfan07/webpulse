import { useEffect, useState } from 'react';

/** Mounted once per acknowledged replay, above the route-specific pages. */
export function BagSyncToast() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), 4000);
    return () => window.clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return <div className="bag-sync-toast" data-testid="bag-sync-toast">
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
    <span role="status">Bag synchronized.</span>
    <button type="button" className="bag-sync-toast-close" aria-label="Dismiss bag synchronization notification" onClick={() => setVisible(false)}>×</button>
  </div>;
}

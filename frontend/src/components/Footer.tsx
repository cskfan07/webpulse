export function Footer({ onOpenMonitor }: { onOpenMonitor: () => void }) {
  return <footer className="footer"><div className="shell footer-inner">
    <div><a href="#top" className="brand">PulseStore<span className="brand-dot">.</span></a><p>Everyday technology. A WebPulse demonstration storefront.</p></div>
    <nav aria-label="Footer navigation"><a href="#catalog">Collection</a><button type="button" className="monitor-link" onClick={onOpenMonitor} aria-controls="webpulse-monitor-panel">Live engine status</button></nav>
    <p className="footer-note">Demo catalog · No real purchases</p>
  </div></footer>;
}

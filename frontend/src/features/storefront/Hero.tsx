export function Hero({ onOpenMonitor }: { onOpenMonitor: () => void }) {
  return <section className="hero" aria-labelledby="hero-title">
    <div className="hero-content">
      <span className="hero-label">THE EVERYDAY EDIT</span>
      <h1 id="hero-title">Upgrade your<br />everyday.</h1>
      <p>Discover thoughtfully selected laptops, audio, displays and accessories for work, play and everything in between.</p>
      <div className="hero-actions"><a className="primary-button" href="#catalog">Shop collection <span aria-hidden="true">↗</span></a><button type="button" className="hero-secondary monitor-link" onClick={onOpenMonitor} aria-controls="webpulse-monitor-panel">Meet WebPulse</button></div>
      <span className="hero-note">A smarter shopping experience, designed for changing connections.</span>
    </div>
    <div className="hero-visual" aria-hidden="true">
      <svg viewBox="0 0 420 280" fill="none" className="hero-art">
        <circle cx="235" cy="134" r="115" stroke="#86ada8" strokeOpacity=".25"/><circle cx="235" cy="134" r="91" stroke="#86ada8" strokeOpacity=".35"/>
        <rect x="91" y="49" width="266" height="164" rx="12" fill="#142d34" stroke="#83a9a6" strokeWidth="2"/>
        <rect x="102" y="60" width="244" height="141" rx="5" fill="#254c50"/>
        <path d="M102 167 168 92l58 51 43-27 77 75v10H102z" fill="#427b78"/><path d="M102 192 170 146l43 18 47-44 86 66v15H102z" fill="#7eb5a5"/>
        <circle cx="224" cy="54" r="2" fill="#b7d4cd"/>
        <path d="M91 213h266l38 21H53z" fill="#b1c8c6"/><path d="M53 234h342l-9 6H62z" fill="#6c9290"/><path d="M190 215h68l-7 5h-54z" fill="#5f8584"/>
        <path d="M47 158v-16a43 43 0 0 1 86 0v16" stroke="#e7d2aa" strokeWidth="10" strokeLinecap="round"/>
        <rect x="34" y="148" width="28" height="58" rx="12" fill="#e7d2aa"/><rect x="118" y="148" width="28" height="58" rx="12" fill="#e7d2aa"/>
        <path d="M275 25h35m-17-17v34M376 99h23m-11-11v22" stroke="#e7d2aa" strokeWidth="2" strokeLinecap="round"/>
      </svg>
      <span className="hero-visual-label">WORK / PLAY / CONNECT</span>
    </div>
  </section>;
}

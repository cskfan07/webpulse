const benefits = [
  { title: 'Explore the collection', text: 'Browse technology by category or search.', href: '#catalog', mark: '↗' },
  { title: 'Connection-aware design', text: 'Choose whether WebPulse applies resource optimization.', href: '#engine', mark: '∿' },
  { title: 'Transparent intelligence', text: 'Inspect live signals and proposed image policies.', href: '#engine', mark: '◎' },
];

export function StoreBenefits({ onOpenMonitor }: { onOpenMonitor: () => void }) {
  return <section className="benefits" aria-label="Store features">
    {benefits.map(benefit => <a className="benefit" key={benefit.title} href={benefit.href} onClick={event => {
      if (benefit.href === '#engine') {
        event.preventDefault();
        onOpenMonitor();
      }
    }}>
      <span className="benefit-mark" aria-hidden="true">{benefit.mark}</span>
      <div><h3>{benefit.title}</h3><p>{benefit.text}</p></div>
    </a>)}
  </section>;
}

import type { EngineSnapshot } from '@webpulse/core';
import { OptimizationSwitch } from '../features/engine/OptimizationSwitch';
import { SearchBar } from './SearchBar';

type HeaderProps = {
  signedIn: boolean;
  onOpenMonitor: () => void;
  monitorOpen: boolean;
  snapshot: EngineSnapshot;
  onChange: (enabled: boolean) => void;
  query: string;
  onSearch: (value: string) => void;
};

export function Header({ snapshot, onChange, query, onSearch, signedIn, onOpenMonitor, monitorOpen }: HeaderProps) {
  return <header className="header">
    <div className="utility-bar"><div className="shell utility-inner">
      <span>Discover everyday technology</span>
      <button type="button" className="network-indicator monitor-link" onClick={onOpenMonitor} aria-controls="webpulse-monitor-panel" aria-expanded={monitorOpen}>
        <span className={`status-dot ${snapshot.monitoring ? 'running' : ''}`} />
        {snapshot.monitoring ? `Monitoring · ${snapshot.prediction.state}` : 'Monitoring starting'}
      </button>
    </div></div>
    <div className="shell header-inner">
      <a className="brand" href="#top" aria-label="PulseStore home"><span className="brand-mark" aria-hidden="true">P</span>PulseStore<span className="brand-dot">.</span></a>
      <SearchBar query={query} onSearch={onSearch} />
      <OptimizationSwitch enabled={snapshot.optimizationEnabled} onChange={onChange} />
    </div>
    <nav className="shell navigation" aria-label="Main navigation">
      <a href="#top">Home</a><a href="#categories">Categories</a><a href="#catalog">Shop collection</a><button type="button" className="monitor-link" onClick={onOpenMonitor} aria-controls="webpulse-monitor-panel" aria-expanded={monitorOpen}>Network intelligence</button><a href="#account">{signedIn ? 'My account' : 'Sign in'}</a><a href="#cart">Bag</a>{signedIn && <><a href="#saved">Saved</a><a href="#orders">Orders</a></>}
    </nav>
  </header>;
}

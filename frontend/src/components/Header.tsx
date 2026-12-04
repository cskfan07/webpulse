import { OptimizationSwitch } from '../features/engine/OptimizationSwitch';
export function Header({ enabled, onChange }: { enabled: boolean; onChange: (enabled: boolean) => void }) {
  return <header className="header"><div className="header-inner"><a className="brand" href="#top"><span className="brand-mark">P</span>PulseStore<span className="brand-dot">.</span></a><nav><a href="#catalog">Collection</a><a href="#engine">Network intelligence</a></nav><OptimizationSwitch enabled={enabled} onChange={onChange}/></div></header>;
}

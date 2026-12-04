export function OptimizationSwitch({ enabled, onChange }: { enabled: boolean; onChange: (enabled: boolean) => void }) {
  return <button className="optimization-switch" role="switch" aria-label="WebPulse optimization" aria-checked={enabled} onClick={() => onChange(!enabled)}>
    <span className={`switch-track ${enabled ? 'active' : ''}`}><span /></span><span>Optimization <strong>{enabled ? 'ON' : 'OFF'}</strong></span>
  </button>;
}

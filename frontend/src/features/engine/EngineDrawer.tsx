import { NetworkLabPanel } from '../lab/NetworkLabPanel';
import type { CatalogComputationStatus } from '../computation/useCatalogComputation';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { EngineSnapshot, CatalogSyncStatus } from '@webpulse/core';
import { EnginePanel, type MonitorSection } from './EnginePanel';
import { useMonitorHistory } from './useMonitorHistory';
import { OptimizationSwitch } from './OptimizationSwitch';

type EngineDrawerProps = {
  snapshot: EngineSnapshot;
  syncStatus: CatalogSyncStatus;
  computationStatus: CatalogComputationStatus;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOptimizationChange: (enabled: boolean) => void;
  toggleRef: RefObject<HTMLButtonElement | null>;
};

/** The drawer controls visibility only. The engine is owned by App. */
export function EngineDrawer({ snapshot, syncStatus, computationStatus, open, onOpenChange, onOptimizationChange, toggleRef }: EngineDrawerProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {dialog.close();toggleRef.current?.focus({preventScroll:true});}
  },[open,toggleRef]);
  const [section, setSection] = useState<MonitorSection>('overview');
  const history = useMonitorHistory(snapshot, computationStatus.browserCompleted);
  const labEnabled = import.meta.env.VITE_NETWORK_LAB === '1';
  const sections: { id: MonitorSection; label: string }[] = [{ id: 'overview', label: 'Overview' }, { id: 'actions', label: 'Actions' }, { id: 'recovery', label: 'Recovery' }];
  if (labEnabled) sections.push({ id: 'lab', label: 'Lab' });
  const state = !snapshot.monitoring ? 'Starting' : snapshot.latestSample?.reachable === false ? 'Unreachable' : snapshot.prediction.state.replaceAll('-', ' ');
  const tone = !snapshot.monitoring ? 'idle' : snapshot.latestSample?.reachable === false || snapshot.prediction.state === 'offline' ? 'unreachable' : snapshot.forecast.preventiveActionRecommended || snapshot.prediction.state === 'degrading' ? 'warning' : snapshot.prediction.state === 'healthy' ? 'healthy' : 'idle';
  return <aside className="engine-drawer" data-tone={tone} aria-label="WebPulse dashboard launcher">
    <button type="button" className="engine-drawer-toggle" ref={toggleRef}
      aria-expanded={open} aria-controls="webpulse-monitor-panel" onClick={() => onOpenChange(!open)}>
      <span className="engine-drawer-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12h5l3-7 4 14 3-7h5" />
        </svg>
      </span>
      <span className="engine-drawer-label">
        <strong>WebPulse dashboard</strong>
        <span className="engine-drawer-summary">
          <span className={`engine-drawer-dot ${snapshot.monitoring ? 'running' : ''}`} aria-hidden="true" />
          {state}
        </span>
      </span>
      <svg className="engine-drawer-chevron" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5-5 5 5" /></svg>
    </button>
    <dialog id="webpulse-monitor-panel" ref={dialogRef} className="engine-drawer-body intelligence-workspace" aria-labelledby="intelligence-title"
      onClick={event=>{if(event.target instanceof Element && event.target.closest('a[href^="#"]')) onOpenChange(false);}}
      onCancel={event=>{event.preventDefault();onOpenChange(false);}} onClose={()=>{onOpenChange(false);toggleRef.current?.focus({preventScroll:true});}}>
      <div className="monitor-sticky">
        <div className="monitor-title"><div><span className="eyebrow">LIVE INTELLIGENCE WORKSPACE</span><h2 id="intelligence-title">WebPulse Intelligence</h2><p className="workspace-subtitle">Observe the connection. Predict degradation. Inspect actual interventions.</p></div><button type="button" className="workspace-return" aria-label="Close network monitor" onClick={() => onOpenChange(false)}>← Back to store</button></div>
        <div className="engine-drawer-toolbar"><span className="monitor-mode">{snapshot.optimizationEnabled ? 'Active · interventions enabled' : 'Shadow · observation only'}</span><OptimizationSwitch enabled={snapshot.optimizationEnabled} onChange={onOptimizationChange} /></div>
        <nav className="monitor-sections" aria-label="Monitor sections">{sections.map(item => <button type="button" key={item.id} aria-pressed={section === item.id} onClick={() => { setSection(item.id); if (contentRef.current) contentRef.current.scrollTop = 0; }}>{item.label}</button>)}</nav>
      </div>
      <div className="monitor-content" ref={contentRef}>
        {labEnabled && <div hidden={section !== 'lab'}><NetworkLabPanel snapshot={snapshot} /></div>}
        {open && <EnginePanel computationStatus={computationStatus} snapshot={snapshot} syncStatus={syncStatus} section={section} history={history} />}
      </div>
    </dialog>
  </aside>;
}

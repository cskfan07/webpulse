import { useEffect, useRef, useState } from 'react';
import type { EngineSnapshot } from '@webpulse/core';

const scenarios = [
  ['stable', 'Stable connectivity · 35s'], ['gradual', 'Gradual degradation · 60s'],
  ['sudden', 'Sudden outage · 45s'], ['unstable', 'Unstable connectivity · 55s'],
  ['recovery', 'Degradation and recovery · 75s'],
] as const;
type LabStatus = { id: string | null; scenario: string | null; running: boolean; elapsedSeconds: number; durationSeconds: number;
  profile: {delayMs: number; kbps: number | null; blocked: boolean}; counts: {requests:number; blocked:number; completed:number; failed:number; payloadBytes:number} };
type Timeline = { at: number; label: string };
const prefix = '/__webpulse_lab/';

export function NetworkLabPanel({ snapshot }: { snapshot: EngineSnapshot }) {
  const [scenario, setScenario] = useState<string>('recovery');
  const [status, setStatus] = useState<LabStatus>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [events, setEvents] = useState<Timeline[]>([]);
  const generation = useRef(0);
  const last = useRef({ id: '', signature: '', sample: 0 });
  const controlling = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const ticket = generation.current;
      try {
        if (!controlling.current) {
          const response = await fetch(prefix + 'status', { signal: controller.signal, cache: 'no-store' });
          if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Lab proxy unavailable');
          const next = await response.json() as LabStatus;
          if (!controller.signal.aborted && ticket === generation.current && !controlling.current) { setStatus(next); setError(''); }
        }
      } catch { if (!controller.signal.aborted && ticket === generation.current && !controlling.current) setError('Start the local lab server on port 4174.'); }
      finally { if (!controller.signal.aborted) timer = setTimeout(poll, 1000); }
    }
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  async function command(action: 'start' | 'stop') {
    if (controlling.current) return;
    controlling.current = true; generation.current++; setBusy(true); setError('');
    try {
      const response = await fetch(prefix + action + (action === 'start' ? `?scenario=${encodeURIComponent(scenario)}` : ''), {
        method: 'POST', headers: {'X-WebPulse-Lab':'control'}, cache: 'no-store', signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Control rejected');
      const next = await response.json() as LabStatus;
      setStatus(next);
    } catch { setError('Lab control unavailable. Check the local server.'); }
    finally { controlling.current = false; setBusy(false); }
  }
  useEffect(() => {
    if (!status?.id) return;
    if (last.current.id !== status.id) {
      last.current = { id:status.id, signature:'', sample:snapshot.latestSample?.timestamp ?? 0 };
      setEvents([{at:0,label:'Scenario started; prior engine history retained.'}]);
      return;
    }
    if (!status.running) return;
    const sample = snapshot.latestSample;
    if (!sample || sample.timestamp <= last.current.sample) return;
    const signature = `${sample.reachable}:${snapshot.prediction.state}:${snapshot.forecast.preventiveActionRecommended}:${snapshot.effectiveStrategy.imageQuality}:${snapshot.optimizationEnabled}`;
    last.current.sample = sample.timestamp;
    if (signature === last.current.signature) return;
    last.current.signature = signature;
    const label = `${sample.reachable ? snapshot.prediction.state : 'Endpoint unreachable'} · ${snapshot.forecast.preventiveActionRecommended ? `warning ~${snapshot.forecast.estimatedLeadSeconds}s` : 'no warning'} · ${snapshot.optimizationEnabled ? 'active' : 'shadow'} / ${snapshot.effectiveStrategy.imageQuality} media`;
    setEvents(old => [...old, {at:status.elapsedSeconds,label}].slice(-20));
  }, [status, snapshot]);
  const p = status?.profile;
  return <section className="network-lab" aria-label="Local network laboratory">
    <div className="lab-heading"><h3>Network laboratory</h3><span>LOCAL TEST</span></div>
    <p>Shapes real backend traffic. The engine sees only measured responses.</p>
    <label htmlFor="lab-scenario">Scenario</label>
    <select id="lab-scenario" value={scenario} onChange={event => setScenario(event.target.value)} disabled={busy || status?.running}>
      {scenarios.map(([id,label]) => <option key={id} value={id}>{label}</option>)}
    </select>
    <div className="lab-controls"><button type="button" onClick={() => void command('start')} disabled={busy || !status || status.running}>Start run</button><button type="button" onClick={() => void command('stop')} disabled={busy || !status?.running}>Stop</button></div>
    {error && <p role="status" className="lab-error">{error}</p>}
    {status && <>
      <div className="lab-progress"><span>{status.running ? 'Running' : status.id ? 'Ended' : 'Ready'}</span><strong>{Math.floor(status.elapsedSeconds)} / {status.durationSeconds} s</strong></div>
      <progress max={status.durationSeconds || 1} value={status.elapsedSeconds} aria-label="Scenario progress" />
      <dl className="lab-measures"><div><dt>Injected delay</dt><dd>{p?.blocked ? 'Blocked' : `${p?.delayMs ?? 0} ms`}</dd></div><div><dt>Response cap</dt><dd>{p?.blocked ? 'Outage' : p?.kbps == null ? 'Uncapped' : `${p.kbps} kbps`}</dd></div><div><dt>Requests / blocked</dt><dd>{status.counts.requests} / {status.counts.blocked}</dd></div><div><dt>Completed / failed</dt><dd>{status.counts.completed} / {status.counts.failed}</dd></div><div><dt>Forwarded body</dt><dd>{(status.counts.payloadBytes/1024).toFixed(2)} KiB</dd></div></dl>
      {events.length > 0 && <details><summary>Observed intervention timeline</summary><ol>{events.map((event,index) => <li key={index}><time>{Math.floor(event.at)}s</time><span>{event.label}</span></li>)}</ol></details>}
    </>}
    <p className="lab-note">Configured profile is not measured latency. Outages block new API/media requests; the shell and lab controls remain online. Timeline is approximate; use fresh browser state for comparisons.</p>
  </section>;
}

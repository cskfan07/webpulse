import type { NetworkSample } from '../types/engine.js';
import type { BandwidthSample } from '../types/network.js';
import { chooseProbeInterval } from './ProbePolicy.js';
import { BANDWIDTH_PROBE_INTERVAL_MS, measureBandwidth } from './BandwidthProbe.js';

export interface MonitorOptions {
  probeUrl: string;
  bandwidthProbeUrl?: string;
  intervalMs?: number;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  isOnline?: () => boolean;
  isHidden?: () => boolean;
}

/** Measures application endpoint response time, not physical network RTT. */
export class NetworkMonitor {
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;
  private generation = 0;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;
  private readonly isOnline: () => boolean;
  private readonly isHidden: () => boolean;
  private readonly recent: NetworkSample[] = [];
  private lastBandwidthAttempt = -Infinity;
  private intervalMs: number;

  constructor(private readonly options: MonitorOptions) {
    this.intervalMs = options.intervalMs ?? 2000;
    this.timeoutMs = options.timeoutMs ?? 4000;
    if (![this.intervalMs, this.timeoutMs].every(value => Number.isFinite(value) && value > 0)) throw new Error('Probe timing must be finite and positive');
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.isOnline = options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine);
    this.isHidden = options.isHidden ?? (() => typeof document !== 'undefined' && document.hidden);
  }

  getIntervalMs(): number { return this.intervalMs; }

  start(onSample: (sample: NetworkSample) => void, onBandwidth?: (sample: BandwidthSample) => void, hasFreshBandwidth?: () => boolean): void {
    if (this.running) return;
    this.running = true;
    const generation = ++this.generation;
    const isCurrent = () => this.running && generation === this.generation;
    const tick = async () => {
      const sample = await this.measure();
      if (!isCurrent()) return;
      this.recent.push(sample);
      if (this.recent.length > 3) this.recent.shift();
      this.intervalMs = this.options.intervalMs ?? chooseProbeInterval(this.recent, this.isHidden());
      onSample(sample);
      if (!isCurrent()) return;
      if (onBandwidth && this.options.bandwidthProbeUrl && !this.isHidden() && this.isOnline()
        && this.recent.length === 3 && chooseProbeInterval(this.recent, false) === 5000
        && Date.now() - this.lastBandwidthAttempt >= BANDWIDTH_PROBE_INTERVAL_MS && !hasFreshBandwidth?.()) {
        this.lastBandwidthAttempt = Date.now();
        const bandwidth = await this.withTimeout(signal => measureBandwidth(this.options.bandwidthProbeUrl!, this.fetcher, signal));
        if (isCurrent() && bandwidth) onBandwidth(bandwidth);
      }
      if (isCurrent()) this.timer = setTimeout(tick, this.intervalMs);
    };
    void tick();
  }

  stop(): void {
    this.running = false;
    ++this.generation;
    clearTimeout(this.timer);
    this.controller?.abort();
    this.recent.length = 0;
  }

  private async withTimeout<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    const controller = new AbortController();
    this.controller = controller;
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try { return await operation(controller.signal); }
    catch { return null; }
    finally {
      clearTimeout(timeout);
      if (this.controller === controller) this.controller = undefined;
    }
  }

  private async measure(): Promise<NetworkSample> {
    const browserOnline = this.isOnline();
    if (!browserOnline) return { timestamp: Date.now(), browserOnline, reachable: false, responseMs: null };
    const started = performance.now();
    const responseMs = await this.withTimeout(async signal => {
      const response = await this.fetcher(this.options.probeUrl, { cache: 'no-store', signal, credentials: 'omit' });
      if (!response.ok) return null;
      await response.arrayBuffer();
      return signal.aborted ? null : Math.round(performance.now() - started);
    });
    return { timestamp: Date.now(), browserOnline: this.isOnline(), reachable: responseMs !== null, responseMs };
  }
}

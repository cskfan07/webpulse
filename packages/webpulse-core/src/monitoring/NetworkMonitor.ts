import type { NetworkSample } from '../types/engine.js';

export interface MonitorOptions {
  probeUrl: string;
  intervalMs?: number;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  isOnline?: () => boolean;
}

/** Measures application endpoint response time, not physical network RTT. */
export class NetworkMonitor {
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;
  private controller?: AbortController;
  private generation = 0;
  private readonly intervalMs: number;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;
  private readonly isOnline: () => boolean;

  constructor(private readonly options: MonitorOptions) {
    this.intervalMs = options.intervalMs ?? 5000;
    this.timeoutMs = options.timeoutMs ?? 4000;
    if (this.intervalMs <= 0 || this.timeoutMs <= 0) throw new Error('Probe timing must be positive');
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.isOnline = options.isOnline ?? (() => typeof navigator === 'undefined' || navigator.onLine);
  }

  start(onSample: (sample: NetworkSample) => void): void {
    if (this.running) return;
    this.running = true;
    const generation = ++this.generation;
    const tick = async () => {
      const sample = await this.measure();
      if (!this.running || generation !== this.generation) return;
      onSample(sample);
      if (this.running && generation === this.generation) {
        this.timer = setTimeout(tick, this.intervalMs);
      }
    };
    void tick();
  }

  stop(): void {
    this.running = false;
    ++this.generation;
    clearTimeout(this.timer);
    this.controller?.abort();
  }

  private async measure(): Promise<NetworkSample> {
    const browserOnline = this.isOnline();
    const timestamp = Date.now();
    if (!browserOnline) return { timestamp, browserOnline, reachable: false, responseMs: null };
    const controller = new AbortController();
    this.controller = controller;
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = performance.now();
    try {
      const response = await this.fetcher(this.options.probeUrl, {
        cache: 'no-store', signal: controller.signal, credentials: 'omit',
      });
      if (!response.ok) throw new Error('Probe endpoint unavailable');
      await response.arrayBuffer();
      return { timestamp, browserOnline, reachable: true, responseMs: Math.round(performance.now() - started) };
    } catch {
      return { timestamp, browserOnline, reachable: false, responseMs: null };
    } finally {
      clearTimeout(timeout);
      if (this.controller === controller) this.controller = undefined;
    }
  }
}

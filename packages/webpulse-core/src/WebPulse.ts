import { NetworkMonitor, type MonitorOptions } from './monitoring/NetworkMonitor.js';
import { PassiveResourceMonitor } from './monitoring/PassiveResourceMonitor.js';
import { summarizeSignals, BANDWIDTH_FRESHNESS_MS } from './signals/NetworkSignals.js';
import { forecastConnectivity } from './prediction/ConnectivityForecaster.js';
import { ForecastEvaluator } from './prediction/ForecastEvaluator.js';
import { predictNetwork } from './prediction/PredictionEngine.js';
import { planResources } from './planning/ResourcePlanner.js';
import { OptimizationController } from './controller/OptimizationController.js';
import type { EngineSnapshot, NetworkSample } from './types/engine.js';
import type { BandwidthSample, ResourceObservation } from './types/network.js';

type Listener = () => void;
function applicationOrigin(probeUrl: string): string | null {
  try { return new URL(probeUrl, typeof location === 'undefined' ? undefined : location.href).origin; }
  catch { return null; }
}
function appendBounded<T>(items: T[], incoming: readonly T[], limit: number): void {
  items.push(...incoming);
  if (items.length > limit) items.splice(0, items.length - limit);
}

export class WebPulse {
  private readonly monitor: NetworkMonitor;
  private readonly passiveMonitor: PassiveResourceMonitor;
  private readonly forecastEvaluator = new ForecastEvaluator();
  private readonly controller = new OptimizationController();
  private readonly samples: NetworkSample[] = [];
  private readonly resources: ResourceObservation[] = [];
  private readonly bandwidth: BandwidthSample[] = [];
  private readonly listeners = new Set<Listener>();
  private monitoring = false;
  private snapshot: EngineSnapshot;

  constructor(options: MonitorOptions) {
    this.monitor = new NetworkMonitor(options);
    this.passiveMonitor = new PassiveResourceMonitor(applicationOrigin(options.probeUrl));
    this.snapshot = this.createSnapshot();
  }

  start(): void {
    if (this.monitoring) return;
    this.monitoring = true;
    this.publish();
    this.passiveMonitor.start(resources => {
      if (!this.monitoring) return;
      appendBounded(this.resources, resources, 120);
      appendBounded(this.bandwidth, resources.flatMap(resource => resource.bandwidth ? [resource.bandwidth] : []), 30);
      this.publish();
    });
    this.monitor.start(sample => {
      this.forecastEvaluator.observe(sample);
      appendBounded(this.samples, [sample], 60);
      this.forecastEvaluator.record(forecastConnectivity(this.samples, sample.timestamp));
      this.publish();
    }, sample => {
      appendBounded(this.bandwidth, [sample], 30);
      this.publish();
    }, () => this.bandwidth.some(sample => Date.now() - sample.timestamp <= BANDWIDTH_FRESHNESS_MS && sample.timestamp <= Date.now()));
  }

  // Only for application teardown, never for the storefront switch.
  stop(): void { this.monitor.stop(); this.passiveMonitor.stop(); this.monitoring = false; this.forecastEvaluator.finishPending(); this.publish(); }
  setOptimizationEnabled(enabled: boolean): void { this.controller.setEnabled(enabled); this.publish(); }
  getSnapshot = (): EngineSnapshot => this.snapshot;
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private createSnapshot(): EngineSnapshot {
    const signals = summarizeSignals(this.samples, this.resources, this.bandwidth, this.monitor.getIntervalMs(), Date.now());
    const prediction = predictNetwork(this.samples);
    const forecast = forecastConnectivity(this.monitoring ? this.samples : []);
    const proposedStrategy = planResources(prediction, forecast);
    return {
      monitoring: this.monitoring,
      optimizationEnabled: this.controller.isEnabled(),
      sampleCount: this.samples.length,
      latestSample: this.samples.at(-1) ?? null,
      signals,
      prediction,
      forecast,
      forecastEvaluation: this.forecastEvaluator.getSummary(),
      recentSamples: this.samples.slice(-30),
      proposedStrategy,
      effectiveStrategy: this.controller.effective(proposedStrategy),
    };
  }

  private publish(): void {
    this.snapshot = this.createSnapshot();
    for (const listener of this.listeners) listener();
  }
}

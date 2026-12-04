import { NetworkMonitor, type MonitorOptions } from './monitoring/NetworkMonitor.js';
import { predictNetwork } from './prediction/PredictionEngine.js';
import { planResources } from './planning/ResourcePlanner.js';
import { OptimizationController } from './controller/OptimizationController.js';
import type { EngineSnapshot, NetworkSample } from './types/engine.js';

type Listener = () => void;

export class WebPulse {
  private readonly monitor: NetworkMonitor;
  private readonly controller = new OptimizationController();
  private readonly samples: NetworkSample[] = [];
  private readonly listeners = new Set<Listener>();
  private monitoring = false;
  private snapshot: EngineSnapshot = this.createSnapshot();

  constructor(options: MonitorOptions) { this.monitor = new NetworkMonitor(options); }

  start(): void {
    if (this.monitoring) return;
    this.monitoring = true;
    this.publish();
    this.monitor.start(sample => {
      this.samples.push(sample);
      if (this.samples.length > 60) this.samples.shift();
      this.publish();
    });
  }

  // Only for application teardown, never for the storefront switch.
  stop(): void { this.monitor.stop(); this.monitoring = false; this.publish(); }
  setOptimizationEnabled(enabled: boolean): void { this.controller.setEnabled(enabled); this.publish(); }
  getSnapshot = (): EngineSnapshot => this.snapshot;
  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private createSnapshot(): EngineSnapshot {
    const prediction = predictNetwork(this.samples);
    const proposedStrategy = planResources(prediction);
    return {
      monitoring: this.monitoring,
      optimizationEnabled: this.controller.isEnabled(),
      sampleCount: this.samples.length,
      latestSample: this.samples.at(-1) ?? null,
      prediction,
      proposedStrategy,
      effectiveStrategy: this.controller.effective(proposedStrategy),
    };
  }

  private publish(): void {
    this.snapshot = this.createSnapshot();
    for (const listener of this.listeners) listener();
  }
}

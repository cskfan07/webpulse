import type { NetworkSample } from '../types/engine.js';
import type { ConnectivityForecast, ForecastEvaluation, ForecastHorizon, ForecastOutcomeCounts, ForecastPoint } from '../types/forecast.js';
import { DEGRADATION_RESPONSE_MS, FORECAST_HORIZONS, OUTCOME_TOLERANCE_MS } from './ForecastConfig.js';

type Outcome = Exclude<keyof ForecastOutcomeCounts, 'pending'>;
const MAX_PENDING = 180;
const emptyCounts = (): ForecastOutcomeCounts => ({ truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0, unobserved: 0, pending: 0 });

/** Score each horizon only once, using the first subsequent probe within its observation window. */
export class ForecastEvaluator {
  private pending: ForecastPoint[] = [];
  private lastIssuedAt = -Infinity;
  private counts = new Map<ForecastHorizon, ForecastOutcomeCounts>(FORECAST_HORIZONS.map(horizon => [horizon, emptyCounts()]));

  record(forecast: ConnectivityForecast): void {
    if (forecast.issuedAt === null || forecast.issuedAt <= this.lastIssuedAt) return;
    this.lastIssuedAt = forecast.issuedAt;
    this.pending.push(...forecast.points);
    while (this.pending.length > MAX_PENDING) this.count(this.pending.shift()!, 'unobserved');
  }

  observe(sample: NetworkSample): void {
    const remaining: ForecastPoint[] = [];
    for (const point of this.pending) {
      if (sample.timestamp < point.targetTimestamp) { remaining.push(point); continue; }
      if (sample.timestamp > point.targetTimestamp + OUTCOME_TOLERANCE_MS || (sample.reachable && (sample.responseMs === null || !Number.isFinite(sample.responseMs)))) {
        this.count(point, 'unobserved'); continue;
      }
      const degraded = !sample.reachable || sample.responseMs! >= DEGRADATION_RESPONSE_MS;
      const outcome = point.degradationExpected ? degraded ? 'truePositive' : 'falsePositive' : degraded ? 'falseNegative' : 'trueNegative';
      this.count(point, outcome);
    }
    this.pending = remaining;
  }

  finishPending(): void {
    for (const point of this.pending) this.count(point, 'unobserved');
    this.pending = [];
  }

  getSummary(): ForecastEvaluation[] {
    return FORECAST_HORIZONS.map(horizonSeconds => ({ horizonSeconds, counts: { ...this.counts.get(horizonSeconds)!, pending: this.pending.filter(point => point.horizonSeconds === horizonSeconds).length } }));
  }

  private count(point: ForecastPoint, outcome: Outcome): void { this.counts.get(point.horizonSeconds)![outcome]++; }
}

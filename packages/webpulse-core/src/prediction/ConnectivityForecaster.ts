import type { NetworkSample } from '../types/engine.js';
import type { ConnectivityForecast, ForecastConfidence } from '../types/forecast.js';
import { fitTimeTrend, type TimedResponse } from './TimeTrend.js';
import { DEGRADATION_RESPONSE_MS, FORECAST_HORIZONS, FORECAST_WINDOW_MS, MAX_SAMPLE_GAP_MS, MAX_FORECAST_AGE_MS, MIN_FORECAST_SAMPLES, MIN_FORECAST_SPAN_MS } from './ForecastConfig.js';

function unavailable(reason: string): ConnectivityForecast {
  return { issuedAt: null, points: [], confidence: null, trendMsPerSecond: null, estimatedLeadSeconds: null, preventiveActionRecommended: false, reason };
}

/** Only use a contiguous, fresh run of reachable probes; never bridge an outage. */
function recentResponses(samples: readonly NetworkSample[], now: number): TimedResponse[] {
  const points: TimedResponse[] = [];
  for (let index = samples.length - 1; index >= 0; index--) {
    const sample = samples[index]!;
    if (!sample.reachable || !sample.browserOnline || sample.responseMs === null || !Number.isFinite(sample.responseMs) || sample.responseMs < 0
      || !Number.isFinite(sample.timestamp) || sample.timestamp > now || now - sample.timestamp > FORECAST_WINDOW_MS) break;
    const next = points.at(-1);
    if (next && next.timestamp - sample.timestamp > MAX_SAMPLE_GAP_MS) break;
    if (next && next.timestamp <= sample.timestamp) continue;
    points.push({ timestamp: sample.timestamp, responseMs: sample.responseMs });
  }
  return points.reverse();
}

/** Confidence is a conservative quality label, not a calibrated probability. */
function confidenceFor(count: number, span: number, error: number, horizon: number): ForecastConfidence {
  if (error > 100 || horizon > span * 2) return 'low';
  if (count >= 6 && error <= 40 && horizon <= span) return 'high';
  return 'medium';
}

export function forecastConnectivity(samples: readonly NetworkSample[], now = Date.now()): ConnectivityForecast {
  const latest = samples.at(-1);
  if (!latest || !latest.reachable || !latest.browserOnline) return unavailable('Forecast unavailable until the endpoint is reachable.');
  if (now - latest.timestamp > MAX_FORECAST_AGE_MS) return unavailable('Latest probe is stale; waiting for a fresh measurement.');
  const points = recentResponses(samples, now);
  if (points.length < MIN_FORECAST_SAMPLES || points.at(-1)!.timestamp - points[0]!.timestamp < MIN_FORECAST_SPAN_MS) {
    return unavailable('Collecting a fresh contiguous network history.');
  }
  const fit = fitTimeTrend(points);
  if (!fit) return unavailable('Insufficient distinct timestamps for a trend.');
  const forecasts = FORECAST_HORIZONS.map(horizonSeconds => {
    const responseMs = Math.max(0, Math.round(fit.level + fit.slope * horizonSeconds));
    return { horizonSeconds, targetTimestamp: latest.timestamp + horizonSeconds * 1000, responseMs,
      degradationExpected: responseMs >= DEGRADATION_RESPONSE_MS,
      confidence: confidenceFor(points.length, fit.spanSeconds, fit.residualError, horizonSeconds) };
  });
  const crossing = fit.slope > 0 ? (DEGRADATION_RESPONSE_MS - fit.level) / fit.slope : Infinity;
  const usableWarning = forecasts.find(point => point.degradationExpected && point.confidence !== 'low' && point.targetTimestamp > now);
  const preventiveActionRecommended = !!usableWarning && crossing > 0 && crossing <= 15 && latest.responseMs! < DEGRADATION_RESPONSE_MS
    && latest.timestamp + crossing * 1000 > now;
  return {
    issuedAt: latest.timestamp, points: forecasts, confidence: forecasts.at(-1)!.confidence,
    trendMsPerSecond: fit.slope,
    estimatedLeadSeconds: preventiveActionRecommended ? Math.max(0, Math.round(crossing - (now - latest.timestamp) / 1000)) : null,
    preventiveActionRecommended,
    reason: preventiveActionRecommended ? 'Projected endpoint delay crosses the degradation threshold within the forecast window.'
      : forecasts.some(point => point.degradationExpected) ? 'Elevated future delay estimated; no new preventive trigger with the available evidence.'
      : 'No threshold crossing estimated within the forecast window.',
  };
}

import type { EngineSnapshot } from '../types/engine.js';
import { MAX_FORECAST_AGE_MS } from '../prediction/ForecastConfig.js';
export type PublicEncoding = 'standard' | 'gzip';
export interface CompressionPolicy {
  proposed: PublicEncoding;
  effective: PublicEncoding;
  reason: string;
}

/** Only the opt-in public JSON representation. Browser negotiates actual Content-Encoding. */
export function compressionPolicy(snapshot: EngineSnapshot | null, now = Date.now()): CompressionPolicy {
  let proposed: PublicEncoding = 'standard';
  let reason = 'Awaiting fresh reachable measurements.';
  const sample = snapshot?.latestSample;
  if (snapshot?.monitoring && sample?.reachable && sample.browserOnline && now >= sample.timestamp && now - sample.timestamp <= MAX_FORECAST_AGE_MS) {
    const forecast = snapshot.forecast;
    if (forecast.preventiveActionRecommended && forecast.issuedAt !== null && now >= forecast.issuedAt && now - forecast.issuedAt <= MAX_FORECAST_AGE_MS) {
      proposed = 'gzip'; reason = 'Forecast warns of degradation; request compression early.';
    } else if (snapshot.prediction.state === 'degrading') {
      proposed = 'gzip'; reason = 'Observed degradation; request compression.';
    } else {
      reason = 'No fresh degradation signal; standard response.';
    }
  }
  return { proposed, effective: snapshot?.optimizationEnabled ? proposed : 'standard', reason };
}

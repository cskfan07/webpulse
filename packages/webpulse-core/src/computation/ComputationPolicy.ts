import type { EngineSnapshot } from '../types/engine.js';
import { MAX_FORECAST_AGE_MS } from '../prediction/ForecastConfig.js';

export const MAX_LOCAL_CATALOG_ITEMS = 500;
export const SMALL_LOCAL_CATALOG_ITEMS = 100;
export const MAX_LOCAL_CATALOG_AGE_MS = 300_000;
export type ComputationLocation = 'server' | 'browser';
export interface ComputationContext {
  hasQuery: boolean;
  catalogLoadedAt: number | null;
  itemCount: number;
  online: boolean;
}
export interface ComputationPolicy {
  proposed: ComputationLocation;
  effective: ComputationLocation;
  reason: string;
  localEligible: boolean;
  estimatedLocalMs: number | null;
  observedEndpointMs: number | null;
}

/** Placement for read-only catalog computation, never authoritative transactions. */
export function computationPolicy(snapshot: EngineSnapshot, context: ComputationContext, now = Date.now()): ComputationPolicy {
  const age = context.catalogLoadedAt === null ? Infinity : now - context.catalogLoadedAt;
  const localEligible = age >= 0 && age <= MAX_LOCAL_CATALOG_AGE_MS && Number.isInteger(context.itemCount) && context.itemCount >= 0 && context.itemCount <= MAX_LOCAL_CATALOG_ITEMS;
  // Explicit rough engineering estimate, not a measured CPU time or a speedup claim.
  const estimatedLocalMs = localEligible ? 1 + context.itemCount * 0.02 : null;
  const sample = snapshot.latestSample;
  const fresh = snapshot.monitoring && sample !== null && now >= sample.timestamp && now - sample.timestamp <= MAX_FORECAST_AGE_MS;
  const observedEndpointMs = fresh && sample.reachable && sample.browserOnline && sample.responseMs !== null && Number.isFinite(sample.responseMs) && sample.responseMs >= 0 ? sample.responseMs : null;
  const forecast = snapshot.forecast;
  const warning = fresh && sample.reachable && sample.browserOnline && forecast.preventiveActionRecommended && forecast.issuedAt !== null && now >= forecast.issuedAt && now - forecast.issuedAt <= MAX_FORECAST_AGE_MS;
  const unavailable = !context.online || (fresh && (!sample.reachable || !sample.browserOnline));
  const degrading = fresh && snapshot.prediction.state === 'degrading';
  let proposed: ComputationLocation = 'server';
  let reason = 'Normal server-side catalog computation.';
  if (!context.hasQuery) reason = 'No filtering or sorting requested; reuse the loaded catalog.';
  else if (!localEligible) reason = 'Complete, bounded, recent local catalog is not available.';
  else if (unavailable) { proposed = 'browser'; reason = 'Connectivity unavailable; compute from the loaded catalog.'; }
  else if ((warning || degrading) && (observedEndpointMs === null || estimatedLocalMs! <= observedEndpointMs)) {
    proposed = 'browser'; reason = warning ? 'Forecast warning; avoid a server query before degradation.' : 'Observed degradation; avoid a server query.';
  } else if (warning || degrading) reason = 'Estimated local cost exceeds the observed endpoint response.';
  else if (fresh && snapshot.prediction.state === 'healthy' && context.itemCount <= SMALL_LOCAL_CATALOG_ITEMS
    && observedEndpointMs !== null && estimatedLocalMs! * 4 <= observedEndpointMs) {
    proposed = 'browser'; reason = 'Small recent catalog; estimated local cost is below the measured endpoint cost.';
  }
  return { proposed, effective: snapshot.optimizationEnabled ? proposed : 'server', reason, localEligible, estimatedLocalMs, observedEndpointMs };
}

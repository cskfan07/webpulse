import type { EngineSnapshot } from '../types/engine.js';

export const BASELINE_SYNC_MS = 30_000;
export const STALE_CATALOG_MS = 45_000;
export const MIN_RECOVERY_DELAY_MS = 5_000;

export interface SyncContext { visible: boolean; tabVisible: boolean; online: boolean }
export interface SyncPolicy { intervalMs: number | null; reason: string }
export interface SyncPolicies { proposed: SyncPolicy; effective: SyncPolicy }

/** Public catalog refresh only; not a mutation or offline replay policy. */
export function catalogSyncPolicy(snapshot: EngineSnapshot, context: SyncContext): SyncPolicies {
  let proposed: SyncPolicy;
  if (!context.visible || !context.tabVisible) proposed = { intervalMs: null, reason: 'Catalog or browser tab not visible.' };
  else if (!context.online || snapshot.prediction.state === 'offline' || snapshot.latestSample?.reachable === false) proposed = { intervalMs: null, reason: 'Connectivity unavailable; pause optional refresh.' };
  else if (!snapshot.monitoring || snapshot.prediction.state === 'warming-up') proposed = { intervalMs: 60_000, reason: 'Awaiting reliable network signals.' };
  else if (snapshot.prediction.state === 'degrading') proposed = { intervalMs: 90_000, reason: 'Observed degradation; reduce polling.' };
  else if (snapshot.forecast.preventiveActionRecommended) proposed = { intervalMs: 60_000, reason: 'Forecast warns of degradation; reduce polling early.' };
  else proposed = { intervalMs: BASELINE_SYNC_MS, reason: 'Healthy network; normal refresh.' };
  const baseline: SyncPolicy = !context.visible || !context.tabVisible
    ? { intervalMs: null, reason: 'Catalog or browser tab not visible.' }
    : { intervalMs: BASELINE_SYNC_MS, reason: 'Shadow mode; normal polling.' };
  return { proposed, effective: snapshot.optimizationEnabled ? proposed : baseline };
}

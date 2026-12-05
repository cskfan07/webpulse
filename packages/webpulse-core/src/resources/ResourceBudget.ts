import type { EngineSnapshot } from '../types/engine.js';

export interface MediaCandidate {
  path: string;
  bytes: number;
  priority: number;
}
export interface ResourcePlan {
  candidate: MediaCandidate | null;
  budgetBytes: number;
  timeoutMs: number;
  reason: string;
}
export const MAX_PREFETCH_BYTES = 32 * 1024;
export const MAX_CACHE_BYTES = 128 * 1024;
export const CACHE_TTL_MS = 5 * 60_000;
export const ATTEMPT_WINDOW_MS = 30_000;

export function isPublicLowMedia(path: string): boolean {
  return /^\/media\/[a-zA-Z0-9_-]+-low\.webp$/.test(path);
}

/** A proposal is calculated in both modes. It never performs I/O. */
export function planPrefetch(snapshot: EngineSnapshot, candidates: readonly MediaCandidate[],
  now: number, snapshotAt: number, blocked: boolean): ResourcePlan {
  const idle = (reason: string): ResourcePlan => ({ candidate: null, budgetBytes: 0, timeoutMs: 0, reason });
  if (blocked) return idle('Prefetch paused by browser visibility or data-saving preference.');
  if (!snapshot.monitoring || !snapshot.latestSample?.reachable || !snapshot.latestSample.browserOnline
    || snapshot.prediction.state === 'offline') return idle('Waiting for a reachable endpoint.');
  const forecast = snapshot.forecast;
  if (!forecast.preventiveActionRecommended || forecast.issuedAt === null || forecast.estimatedLeadSeconds === null
    || now - forecast.issuedAt > 8000 || now < forecast.issuedAt) return idle('No fresh preventive forecast.');
  const remaining = forecast.estimatedLeadSeconds - Math.max(0, now - snapshotAt) / 1000;
  const seconds = Math.min(4, remaining - 1);
  if (seconds < 1) return idle('Insufficient time before estimated degradation.');
  const bandwidth = snapshot.signals.bandwidth;
  const measured = bandwidth && Number.isFinite(bandwidth.mbps) && bandwidth.mbps > 0
    && now >= bandwidth.timestamp && now - bandwidth.timestamp <= 60_000;
  // Reserve 75% of measured path capacity for foreground work. Unknown path: 8 KiB ceiling.
  const budgetBytes = Math.max(0, Math.floor(Math.min(MAX_PREFETCH_BYTES,
    measured ? bandwidth.mbps * 1_000_000 / 8 * seconds * .25 : 8192)));
  const candidate = [...candidates].filter(item => isPublicLowMedia(item.path) && Number.isSafeInteger(item.bytes)
    && item.bytes > 0 && item.bytes <= budgetBytes && Number.isFinite(item.priority))
    .sort((a,b) => b.priority - a.priority || a.bytes - b.bytes || a.path.localeCompare(b.path))[0] ?? null;
  return { candidate, budgetBytes, timeoutMs: Math.floor(seconds * 1000), reason: candidate
    ? 'Likely upcoming image fits the preventive budget.' : 'No eligible upcoming image fits the current budget.' };
}

import type { NetworkSample } from '../types/engine.js';

/** Delay after a completed probe, not a promise of background timer precision. */
export function chooseProbeInterval(samples: readonly NetworkSample[], hidden: boolean): number {
  const latest = samples.at(-1);
  if (hidden) return 15_000;
  if (!latest?.browserOnline) return 5_000;
  if (!latest.reachable) return 5_000;
  const recent = samples.slice(-3);
  if (recent.length < 3) return 2_000;
  if (recent.some(s => !s.reachable || (s.responseMs ?? 0) >= 350)) return 2_000;
  const times = recent.map(s => s.responseMs ?? 0);
  if (Math.max(...times) - Math.min(...times) >= 100) return 2_000;
  return 5_000;
}

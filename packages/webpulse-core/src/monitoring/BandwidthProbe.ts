import type { BandwidthSample } from '../types/network.js';

export const BANDWIDTH_PROBE_BYTES = 4 * 1024;
export const BANDWIDTH_PROBE_INTERVAL_MS = 120_000;

/** Effective application-path download rate; includes request/server overhead. */
export async function measureBandwidth(url: string, fetcher: typeof fetch, signal: AbortSignal): Promise<BandwidthSample | null> {
  const started = performance.now();
  const response = await fetcher(url, { cache: 'no-store', credentials: 'omit', signal });
  if (!response.ok || response.headers.get('content-length') !== String(BANDWIDTH_PROBE_BYTES)) return null;
  const body = await response.arrayBuffer();
  const elapsedMs = performance.now() - started;
  if (signal.aborted || body.byteLength !== BANDWIDTH_PROBE_BYTES || elapsedMs < 1) return null;
  return { timestamp: Date.now(), mbps: body.byteLength * 8 / elapsedMs / 1000, source: 'active-probe', bytes: body.byteLength };
}

import { compressionPolicy, type CompressionPolicy, type PublicEncoding } from './CompressionPolicy.js';
import type { EngineSnapshot } from '../types/engine.js';

export interface CompressionMeasurement { rawBytes: number; encodedBytes: number; encoding: PublicEncoding; compressionMs: number }
export interface CompressionStatus extends CompressionPolicy {
  measured: number; unknown: number; gzipResponses: number; requested: number;
  rawBytes: number; encodedBytes: number; savedBytes: number; compressionMs: number;
  last: CompressionMeasurement | null;
}
const integerHeader = (headers: Headers, name: string): number | null => {
  const value = headers.get(name);
  if (value === null || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
};
/** Validate origin-server body accounting; never equate these sizes with wire bytes. */
export function readCompressionMeasurement(headers: Headers): CompressionMeasurement | null {
  const rawBytes = integerHeader(headers, 'X-WebPulse-Raw-Bytes');
  const encodedBytes = integerHeader(headers, 'X-WebPulse-Encoded-Bytes');
  const length = integerHeader(headers, 'Content-Length');
  const msHeader = headers.get('X-WebPulse-Compression-Ms');
  const compressionMs = msHeader !== null && /^\d+(?:\.\d+)?$/.test(msHeader) ? Number(msHeader) : NaN;
  const coding = headers.get('Content-Encoding')?.trim().toLowerCase();
  if (rawBytes === null || encodedBytes === null || length !== encodedBytes || rawBytes < 1 || encodedBytes < 1 || encodedBytes > rawBytes || !Number.isFinite(compressionMs)) return null;
  if (coding === 'gzip' && encodedBytes < rawBytes) return { rawBytes, encodedBytes, compressionMs, encoding: 'gzip' };
  if ((!coding || coding === 'identity') && encodedBytes === rawBytes) return { rawBytes, encodedBytes, compressionMs, encoding: 'standard' };
  return null;
}
export class PublicCompressionTracker {
  private snapshot: EngineSnapshot | null = null;
  private listeners = new Set<() => void>();
  private counts = { measured: 0, unknown: 0, gzipResponses: 0, requested: 0, rawBytes: 0, encodedBytes: 0, savedBytes: 0, compressionMs: 0, last: null as CompressionMeasurement | null };
  private status: CompressionStatus = { ...compressionPolicy(null), ...this.counts };
  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  update(snapshot: EngineSnapshot | null): void { this.snapshot = snapshot; this.publish(); }
  // Decide when the scheduler actually dispatches, not when a request joins the queue.
  begin(): PublicEncoding {
    const encoding = compressionPolicy(this.snapshot).effective;
    if (encoding === 'gzip') this.counts.requested++;
    this.publish();
    return encoding;
  }
  record(headers: Headers): void {
    const result = readCompressionMeasurement(headers);
    if (!result) this.counts.unknown++;
    else {
      this.counts.measured++;
      if (result.encoding === 'gzip') this.counts.gzipResponses++;
      this.counts.rawBytes += result.rawBytes;
      this.counts.encodedBytes += result.encodedBytes;
      this.counts.savedBytes += result.rawBytes - result.encodedBytes;
      this.counts.compressionMs += result.compressionMs;
      this.counts.last = result;
    }
    this.publish();
  }
  private publish(): void {
    this.status = { ...compressionPolicy(this.snapshot), ...this.counts };
    for (const listener of this.listeners) listener();
  }
}

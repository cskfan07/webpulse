import type { EngineSnapshot } from '../types/engine.js';
import { ATTEMPT_WINDOW_MS, isPublicLowMedia, planPrefetch, type MediaCandidate, type ResourcePlan } from './ResourceBudget.js';
import { MediaPrefetchCache } from './MediaPrefetchCache.js';

export interface PrefetchStatus {
  plan: ResourcePlan;
  active: boolean;
  running: boolean;
  completed: number;
  cancelled: number;
  failed: number;
  bodyBytes: number;
  cacheHits: number;
  cacheBytes: number;
  cachedImages: number;
  lastAction: string;
}
interface Options { origin: string; fetcher?: typeof fetch; now?: () => number; blocked?: () => boolean; onCached?: (path: string, blob: Blob) => void; }

export class ProactiveMediaManager {
  private readonly cache = new MediaPrefetchCache();
  private readonly contexts = new Map<string, readonly MediaCandidate[]>();
  private readonly listeners = new Set<() => void>();
  private readonly recentAttempts = new Map<string, number>();
  private readonly demand = new Map<string, number>();
  private readonly origin: string;
  private readonly now: () => number;
  private readonly fetcher: typeof fetch;
  private readonly blocked: () => boolean;
  private readonly onCached?: Options['onCached'];
  private snapshot?: EngineSnapshot;
  private snapshotAt = 0;
  private task?: { path: string; controller: AbortController };
  private status: PrefetchStatus = {
    plan: { candidate: null, budgetBytes: 0, timeoutMs: 0, reason: 'Waiting for network intelligence.' }, active: false,
    running: false, completed: 0, cancelled: 0, failed: 0, bodyBytes: 0, cacheHits: 0, cacheBytes: 0, cachedImages: 0, lastAction: 'No prefetch attempted.',
  };
  constructor(options: Options) {
    this.origin = new URL(options.origin).origin;
    this.now = options.now ?? Date.now;
    this.fetcher = options.fetcher ?? ((...args) => fetch(...args));
    this.blocked = options.blocked ?? (() => false);
    this.onCached = options.onCached;
  }
  getSnapshot = (): PrefetchStatus => this.status;
  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(changes: Partial<PrefetchStatus>): void {
    this.status = { ...this.status, ...changes, cacheBytes: this.cache.bytes, cachedImages: this.cache.count };
    for (const listener of this.listeners) listener();
  }
  update(snapshot: EngineSnapshot): void { this.snapshot = snapshot; this.snapshotAt = this.now(); this.refresh(); }
  setContext(owner: string, candidates: readonly MediaCandidate[]): void {
    if (candidates.length) this.contexts.set(owner, candidates.slice(0, 8)); else this.contexts.delete(owner);
    this.refresh();
  }
  stop(): void { this.snapshot = undefined; this.contexts.clear(); this.task?.controller.abort(); this.publish({ active: false, plan: { candidate: null, budgetBytes: 0, timeoutMs: 0, reason: 'Monitoring stopped.' } }); }
  /** Foreground reads never wait for speculative downloads; OFF bypasses this cache. */
  acquire(path: string, enabled: boolean): Blob | undefined {
    if (!isPublicLowMedia(path)) return undefined;
    const now = this.now();
    this.demand.set(path, now);
    if (this.task?.path === path) this.task.controller.abort();
    const blob = enabled && this.status.active ? this.cache.get(path, now) : undefined;
    if (blob) this.publish({ cacheHits: this.status.cacheHits + 1, lastAction: 'Prefetched image used by foreground view.' });
    return blob;
  }
  refresh(): void {
    if (!this.snapshot) return;
    const now = this.now(); this.cache.prune(now);
    for (const [path, timestamp] of this.recentAttempts) if (now - timestamp >= ATTEMPT_WINDOW_MS) this.recentAttempts.delete(path);
    for (const [path, timestamp] of this.demand) if (now - timestamp >= ATTEMPT_WINDOW_MS) this.demand.delete(path);
    const candidates = [...this.contexts.values()].flat().filter(c => !this.cache.has(c.path) && !this.demand.has(c.path)
      && (!this.recentAttempts.has(c.path) || this.task?.path === c.path));
    const plan = planPrefetch(this.snapshot, candidates, now, this.snapshotAt, this.blocked());
    const active = this.snapshot.monitoring && this.snapshot.optimizationEnabled;
    if (this.task && (!active || plan.candidate?.path !== this.task.path)) this.task.controller.abort();
    this.publish({ plan, active });
    if (!active || !plan.candidate || this.task || this.recentAttempts.size >= 2) return;
    const task = { path: plan.candidate.path, controller: new AbortController() };
    this.task = task; this.recentAttempts.set(task.path, now);
    this.publish({ running: true, lastAction: 'Downloading predicted public image.' });
    void this.execute(task, plan);
  }
  private async execute(task: { path: string; controller: AbortController }, plan: ResourcePlan): Promise<void> {
    const signal = task.controller.signal;
    const timeout = setTimeout(() => task.controller.abort(), plan.timeoutMs);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let bytes = 0;
    try {
      const options: RequestInit & { priority: 'low' } = { signal, credentials: 'omit', redirect: 'error', cache: 'no-store', priority: 'low' };
      const response = await this.fetcher(`${this.origin}${task.path}`, options);
      if (!response.ok || response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'image/webp' || !response.body) throw new Error('Unexpected media response');
      const limit = Math.min(plan.budgetBytes, plan.candidate!.bytes);
      const length = response.headers.get('content-length');
      if (length !== null && (!Number.isFinite(Number(length)) || Number(length) > limit)) throw new Error('Media exceeds budget');
      reader = response.body.getReader(); const chunks: ArrayBuffer[] = [];
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        bytes += value.byteLength;
        if (signal.aborted) throw new Error('Cancelled');
        if (bytes > limit) throw new Error('Media exceeds budget');
        chunks.push(Uint8Array.from(value).buffer);
      }
      if (signal.aborted) throw new Error('Cancelled');
      if (bytes !== plan.candidate!.bytes) throw new Error('Media size differs from manifest');
      const blob = new Blob(chunks, { type: 'image/webp' });
      this.cache.put(task.path, blob, this.now());
      try { this.onCached?.(task.path, blob); } catch { /* optional persistence must not change prefetch outcome */ }
      this.publish({ completed: this.status.completed + 1, lastAction: 'Public image prefetched and retained in memory.' });
    } catch {
      this.publish(signal.aborted ? { cancelled: this.status.cancelled + 1, lastAction: 'Prefetch cancelled.' }
        : { failed: this.status.failed + 1, lastAction: 'Prefetch failed or exceeded its budget.' });
    } finally {
      clearTimeout(timeout);
      if (reader) { try { await reader.cancel(); } catch { /* stream already closed */ } }
      if (!signal.aborted) task.controller.abort();
      this.task = undefined;
      this.publish({ running: false, bodyBytes: this.status.bodyBytes + bytes });
    }
  }
}

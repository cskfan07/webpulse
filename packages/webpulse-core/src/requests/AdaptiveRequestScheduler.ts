import type { EngineSnapshot } from '../types/engine.js';

export type RequestPriority = 'foreground' | 'background';
export interface RequestSchedulerStatus {
  active: boolean;
  proposedDeferral: boolean;
  reason: string;
  running: number;
  queued: number;
  deferred: number;
  dispatched: number;
  coalesced: number;
  completed: number;
  failed: number;
  cancelled: number;
  expired: number;
}
interface Subscriber {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  detach: () => void;
}
interface Job {
  key: string;
  priority: RequestPriority;
  task: (signal: AbortSignal) => Promise<unknown>;
  controller: AbortController;
  subscribers: Set<Subscriber>;
  timer?: ReturnType<typeof setTimeout>;
  running: boolean;
  ended: boolean;
  shared: boolean;
}
export interface RequestSchedulerOptions {
  maxConcurrent?: number;
  maxQueued?: number;
  maxWaitMs?: number;
}
const abortError = () => new DOMException('Request cancelled', 'AbortError');
export class DeferredRequestError extends Error {
  constructor(message = 'Background request deferred; try again when connectivity improves.') { super(message); this.name = 'DeferredRequestError'; }
}

/** Schedule public, idempotent reads only. Key identifies the full response contract.
 * Never pass authenticated reads, mutations, or tasks with side effects. */
export class AdaptiveRequestScheduler {
  private readonly jobs = new Set<Job>();
  private readonly shared = new Map<string, Job>();
  private readonly listeners = new Set<() => void>();
  private readonly maxConcurrent: number;
  private readonly maxQueued: number;
  private readonly maxWaitMs: number;
  private active = false;
  private hold = false;
  private reason = 'Waiting for network signals.';
  private counts = { deferred: 0, dispatched: 0, coalesced: 0, completed: 0, failed: 0, cancelled: 0, expired: 0 };
  private status: RequestSchedulerStatus = { active: false, proposedDeferral: false, reason: this.reason, running: 0, queued: 0, ...this.counts };

  constructor(options: RequestSchedulerOptions = {}) {
    this.maxConcurrent = Math.max(2, Math.floor(options.maxConcurrent ?? 3));
    this.maxQueued = Math.max(1, Math.floor(options.maxQueued ?? 24));
    this.maxWaitMs = Math.max(1, options.maxWaitMs ?? 20_000);
  }
  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };

  update(snapshot: EngineSnapshot, blocked = false): void {
    this.active = snapshot.optimizationEnabled;
    this.hold = blocked || !snapshot.monitoring || snapshot.prediction.state !== 'healthy' || snapshot.forecast.preventiveActionRecommended;
    this.reason = blocked ? 'Browser offline or hidden.' : snapshot.forecast.preventiveActionRecommended ? 'Forecast warns of degradation.' : this.hold ? 'Awaiting healthy network measurements.' : 'Network currently healthy.';
    this.drain();
  }

  request<T>(key: string, priority: RequestPriority, task: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortError());
    let job = this.active ? this.shared.get(key) : undefined;
    if (job) {
      this.counts.coalesced++;
      if (priority === 'foreground') job.priority = 'foreground';
    } else {
      const running = [...this.jobs].filter(item => item.running).length;
      const queued = this.jobs.size - running;
      const waits = this.active && (running >= this.maxConcurrent || (priority === 'background' && (this.hold || running >= this.maxConcurrent - 1 || [...this.jobs].some(item => item.running && item.priority === 'background'))));
      if (waits && queued >= this.maxQueued) {
        const optional = priority === 'foreground' ? [...this.jobs].find(item => !item.running && item.priority === 'background') : undefined;
        if (optional) this.finish(optional, 'cancelled', new DeferredRequestError('Background request displaced by foreground demand.'), false);
        else {
          this.counts.failed++; this.publish();
          return Promise.reject(new DeferredRequestError('Public request queue is full; try again.'));
        }
      }
      job = { key, priority, task, controller: new AbortController(), subscribers: new Set(), running: false, ended: false, shared: this.active };
      this.jobs.add(job);
      if (job.shared) this.shared.set(key, job);
      if (waits) this.counts.deferred++;
      const pending = job;
      job.timer = setTimeout(() => this.finish(pending, 'expired', new DeferredRequestError('Public request waited too long; try again.')), this.maxWaitMs);
    }
    const current = job;
    const result = new Promise<T>((resolve, reject) => {
      const cancel = () => {
        current.subscribers.delete(subscriber);
        subscriber.detach(); reject(abortError());
        if (!current.subscribers.size) this.finish(current, 'cancelled', abortError());
      };
      const subscriber: Subscriber = { resolve: value => resolve(value as T), reject, detach: () => signal?.removeEventListener('abort', cancel) };
      current.subscribers.add(subscriber);
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
    });
    this.drain();
    return result;
  }

  stop(): void {
    // Avoid dispatching queued work while tearing down the scheduler.
    for (const job of [...this.jobs]) this.finish(job, 'cancelled', abortError(), false);
    this.publish();
  }

  private drain(): void {
    const queued = [...this.jobs].filter(job => !job.running && !job.ended);
    queued.sort((a, b) => Number(b.priority === 'foreground') - Number(a.priority === 'foreground'));
    for (const job of queued) {
      const running = [...this.jobs].filter(item => item.running);
      if (this.active && (running.length >= this.maxConcurrent || (job.priority === 'background' && (this.hold || running.length >= this.maxConcurrent - 1 || running.some(item => item.priority === 'background'))))) continue;
      this.start(job);
    }
    this.publish();
  }

  private start(job: Job): void {
    job.running = true;
    clearTimeout(job.timer);
    this.counts.dispatched++;
    Promise.resolve().then(() => {
      if (job.controller.signal.aborted) throw abortError();
      return job.task(job.controller.signal);
    }).then(value => this.finish(job, 'completed', value), error => this.finish(job, 'failed', error));
  }

  private finish(job: Job, outcome: 'completed' | 'failed' | 'cancelled' | 'expired', value: unknown, drain = true): void {
    if (job.ended) return;
    job.ended = true;
    clearTimeout(job.timer);
    this.jobs.delete(job);
    if (this.shared.get(job.key) === job) this.shared.delete(job.key);
    if (outcome === 'cancelled' || outcome === 'expired') job.controller.abort();
    this.counts[outcome]++;
    for (const subscriber of job.subscribers) {
      subscriber.detach();
      if (outcome === 'completed') subscriber.resolve(value); else subscriber.reject(value);
    }
    job.subscribers.clear();
    if (drain) this.drain();
  }

  private publish(): void {
    const running = [...this.jobs].filter(job => job.running).length;
    this.status = { active: this.active, proposedDeferral: this.hold, reason: this.reason, running, queued: this.jobs.size - running, ...this.counts };
    for (const listener of this.listeners) listener();
  }
}

import type { EngineSnapshot } from '../types/engine.js';
import type { RequestPriority } from '../requests/AdaptiveRequestScheduler.js';
import { catalogSyncPolicy, BASELINE_SYNC_MS, STALE_CATALOG_MS, MIN_RECOVERY_DELAY_MS, type SyncContext, type SyncPolicies } from './CatalogSyncPolicy.js';

export interface CatalogSyncStatus extends SyncPolicies {
  active: boolean;
  running: boolean;
  nextAttemptAt: number | null;
  lastSuccessAt: number | null;
  stale: boolean;
  attempts: number;
  completed: number;
  failed: number;
  cancelled: number;
  recoveryAttempts: number;
}
interface Clock { now: () => number; schedule: (callback: () => void, delay: number) => () => void }
const realClock: Clock = { now: Date.now, schedule: (callback, delay) => { const timer = setTimeout(callback, delay); return () => clearTimeout(timer); } };
type RefreshTask = (priority: RequestPriority, signal: AbortSignal) => Promise<void>;
const initialPolicy = { intervalMs: null, reason: 'Waiting for catalog context.' };

/** Completion-anchored, single-flight refresh loop. No writes, persistence or retries of mutations. */
export class AdaptiveCatalogSync {
  private task: RefreshTask | null = null;
  private context: SyncContext = { visible: false, tabVisible: false, online: true };
  private policies: SyncPolicies = { proposed: initialPolicy, effective: initialPolicy };
  private active = false;
  private lastFinished: number | null = null;
  private lastSuccess: number | null = null;
  private initialAttempted = false;
  private recovery = false;
  private flight: { controller: AbortController; priority: RequestPriority } | null = null;
  private timer: (() => void) | null = null;
  private due: number | null = null;
  private counts = { attempts: 0, completed: 0, failed: 0, cancelled: 0, recoveryAttempts: 0 };
  private listeners = new Set<() => void>();
  private status: CatalogSyncStatus = { ...this.policies, active: false, running: false, nextAttemptAt: null, lastSuccessAt: null, stale: false, ...this.counts };

  constructor(private readonly clock: Clock = realClock) {}
  getSnapshot = () => this.status;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };

  start(task: RefreshTask): void { this.task = task; this.reconcile(); }
  stop(): void { this.task = null; this.clearTimer(); this.cancel(); if (this.lastSuccess === null) this.initialAttempted = false; this.publish(); }

  update(snapshot: EngineSnapshot, context: SyncContext): void {
    const previous = this.policies.effective.intervalMs;
    const wasActive = this.active;
    const wasVisible = this.context.visible && this.context.tabVisible;
    const wasOnline = this.context.online;
    this.context = context;
    this.active = snapshot.optimizationEnabled;
    this.policies = catalogSyncPolicy(snapshot, context);
    const next = this.policies.effective.intervalMs;
    const visible = context.visible && context.tabVisible;
    if (!context.visible || !context.tabVisible || (this.active && next === null)) {
      if (this.flight?.priority === 'background' || !context.visible) this.cancel();
    }
    if (!wasVisible && visible && this.lastSuccess === null && !this.flight) this.initialAttempted = false;
    // Never turn switch-OFF into a recovery burst; return to the baseline cadence.
    if (!this.active) this.recovery = false;
    else if (next === BASELINE_SYNC_MS && (previous !== BASELINE_SYNC_MS || !wasOnline || !wasVisible || !wasActive)) {
      if (this.initialAttempted && (this.lastSuccess === null || this.clock.now() - this.lastSuccess >= BASELINE_SYNC_MS || (wasActive && previous === null))) this.recovery = true;
    }
    if (next !== BASELINE_SYNC_MS) this.recovery = false;
    this.reconcile();
  }

  /** Explicit user retry is foreground, even when adaptive background refresh is paused. */
  refreshNow(): void {
    if (!this.task || !this.context.visible || !this.context.tabVisible) return;
    if (this.flight?.priority === 'foreground') return;
    this.cancel(); this.recovery = false; this.run('foreground', false);
  }

  private clearTimer(): void { this.timer?.(); this.timer = null; this.due = null; }
  private cancel(): void {
    const flight = this.flight;
    if (!flight) return;
    this.flight = null; this.counts.cancelled++; this.lastFinished = this.clock.now();
    flight.controller.abort();
  }
  private reconcile(): void {
    const now = this.clock.now();
    if (!this.task || this.flight || !this.context.visible || !this.context.tabVisible) { this.clearTimer(); this.publish(); return; }
    if (!this.initialAttempted) { this.run('foreground', false); return; }
    const interval = this.policies.effective.intervalMs;
    if (interval === null) { this.clearTimer(); this.publish(); return; }
    const target = (this.lastFinished ?? now) + (this.recovery ? MIN_RECOVERY_DELAY_MS : interval);
    if (target <= now) { this.run('background', this.recovery); return; }
    if (target !== this.due) {
      this.clearTimer(); this.due = target;
      this.timer = this.clock.schedule(() => { this.timer = null; this.due = null; this.reconcile(); }, target - now);
    }
    this.publish();
  }
  private run(priority: RequestPriority, recovery: boolean): void {
    const task = this.task;
    if (!task || this.flight) return;
    this.clearTimer(); this.recovery = false; this.initialAttempted = true;
    const flight = { controller: new AbortController(), priority };
    this.flight = flight; this.counts.attempts++;
    if (recovery) this.counts.recoveryAttempts++;
    this.publish();
    Promise.resolve().then(() => {
      if (flight.controller.signal.aborted) return;
      return task(priority, flight.controller.signal);
    }).then(() => this.finish(flight, true), () => this.finish(flight, false));
  }
  private finish(flight: NonNullable<AdaptiveCatalogSync['flight']>, success: boolean): void {
    if (this.flight !== flight) return;
    this.flight = null; this.lastFinished = this.clock.now();
    if (success) { this.lastSuccess = this.lastFinished; this.counts.completed++; }
    else this.counts.failed++;
    this.reconcile();
  }
  private publish(): void {
    const next: CatalogSyncStatus = { ...this.policies, active: this.active, running: Boolean(this.flight), nextAttemptAt: this.due, lastSuccessAt: this.lastSuccess,
      stale: this.lastSuccess !== null && this.clock.now() - this.lastSuccess >= STALE_CATALOG_MS, ...this.counts };
    const old = this.status;
    if (old.proposed.intervalMs === next.proposed.intervalMs && old.proposed.reason === next.proposed.reason && old.effective.intervalMs === next.effective.intervalMs && old.effective.reason === next.effective.reason &&
      old.active === next.active && old.running === next.running && old.nextAttemptAt === next.nextAttemptAt && old.lastSuccessAt === next.lastSuccessAt && old.stale === next.stale &&
      old.attempts === next.attempts && old.completed === next.completed && old.failed === next.failed && old.cancelled === next.cancelled && old.recoveryAttempts === next.recoveryAttempts) return;
    this.status = next; this.listeners.forEach(listener => listener());
  }
}

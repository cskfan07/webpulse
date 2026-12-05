import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { EngineSnapshot } from '@webpulse/core';
import { publicMediaManager } from '../resources/publicMediaManager';
import { publicRequestScheduler } from '../requests/publicRequestScheduler';
import { recordChanges, type MonitorEvent, type MonitorReading } from './monitorHistory';

export function useMonitorHistory(snapshot: EngineSnapshot, localQueries: number) {
  const media = useSyncExternalStore(publicMediaManager.subscribe, publicMediaManager.getSnapshot);
  const scheduler = useSyncExternalStore(publicRequestScheduler.subscribe, publicRequestScheduler.getSnapshot);
  const previous = useRef<MonitorReading | null>(null);
  const [history, setHistory] = useState<MonitorEvent[]>([]);
  useEffect(() => {
    const next: MonitorReading = { monitoring: snapshot.monitoring, enabled: snapshot.optimizationEnabled,
      state: snapshot.prediction.state, reachable: snapshot.latestSample?.reachable ?? null,
      warning: snapshot.forecast.preventiveActionRecommended, quality: snapshot.effectiveStrategy.imageQuality,
      prefetches: media.completed, cacheHits: media.cacheHits, deferred: scheduler.deferred, localQueries };
    const before = previous.current;
    previous.current = next;
    const at = Date.now();
    setHistory(old => recordChanges(before, next, old, at));
  }, [snapshot, media.completed, media.cacheHits, scheduler.deferred, localQueries]);
  return history;
}

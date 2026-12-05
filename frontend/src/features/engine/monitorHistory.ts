/** Presentation-only session history. No private data or network calls. */
export type MonitorReading = {
  monitoring: boolean;
  enabled: boolean;
  state: string;
  reachable: boolean | null;
  warning: boolean;
  quality: string;
  prefetches: number;
  cacheHits: number;
  deferred: number;
  localQueries: number;
};
export type MonitorEvent = { id: number; at: number; label: string };
export const HISTORY_LIMIT = 30;
export function recordChanges(previous: MonitorReading | null, next: MonitorReading, history: MonitorEvent[], at: number): MonitorEvent[] {
  const labels: string[] = [];
  if (!previous) {
    labels.push(`Monitor session · ${next.enabled ? 'Active' : 'Shadow'} mode`);
  } else {
    if (previous.monitoring !== next.monitoring) labels.push(next.monitoring ? 'Monitoring started' : 'Monitoring stopped');
    if (previous.enabled !== next.enabled) labels.push(next.enabled ? 'Optimization enabled' : 'Shadow mode enabled');
    if (previous.reachable !== next.reachable && next.reachable !== null) labels.push(next.reachable ? 'Endpoint reachable' : 'Endpoint unreachable');
    if (previous.state !== next.state) labels.push(`Network state: ${next.state.replaceAll('-', ' ')}`);
    if (previous.warning !== next.warning) labels.push(next.warning ? 'Forecast warning raised' : 'Forecast warning cleared');
    if (previous.quality !== next.quality) labels.push(`Effective media policy: ${next.quality}`);
    for (const [key, label] of [['prefetches', 'Prefetch completed'], ['cacheHits', 'Prefetched resource reused'], ['deferred', 'Public request deferred'], ['localQueries', 'Local query completed']] as const) {
      const delta = next[key] - previous[key];
      if (delta > 0) labels.push(`${label} ×${delta}`);
    }
  }
  if (!labels.length) return history;
  const start = (history.at(-1)?.id ?? 0) + 1;
  return [...history, ...labels.map((label, index) => ({ id: start + index, at, label }))].slice(-HISTORY_LIMIT);
}

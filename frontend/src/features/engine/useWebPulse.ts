import { savedOptimization, setCacheEnabled, OPTIMIZATION_PREF } from '../cache/publicCache';
import { useEffect, useSyncExternalStore } from 'react';
import { publicCompression } from '../compression/publicCompression';
import { WebPulse } from '@webpulse/core';
import { API_URL } from '../../services/api';
import { publicMediaManager } from '../resources/publicMediaManager';
import { publicRequestScheduler, backgroundBlocked } from '../requests/publicRequestScheduler';
const engine = new WebPulse({ probeUrl: `${API_URL}/api/network/ping`, bandwidthProbeUrl: `${API_URL}/api/network/bandwidth` });
engine.setOptimizationEnabled(savedOptimization());
export function useWebPulse() {
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  useEffect(() => {
    const updateScheduler = () => publicRequestScheduler.update(engine.getSnapshot(), backgroundBlocked());
    const unsubscribe = engine.subscribe(() => { publicCompression.update(engine.getSnapshot()); publicMediaManager.update(engine.getSnapshot()); updateScheduler(); });
    const refresh = () => { publicMediaManager.refresh(); updateScheduler(); };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener('online', refresh);
    const onStorage = (event: StorageEvent) => { if (event.key === OPTIMIZATION_PREF || event.key === null) { const enabled = savedOptimization(); setCacheEnabled(enabled); engine.setOptimizationEnabled(enabled); } };
    window.addEventListener('storage', onStorage);
    setCacheEnabled(engine.getSnapshot().optimizationEnabled);
    engine.start();
    return () => { window.removeEventListener('storage', onStorage); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('offline', refresh); window.removeEventListener('online', refresh); unsubscribe(); publicMediaManager.stop(); publicRequestScheduler.stop(); engine.stop(); publicCompression.update(null); };
  }, []);
  return { snapshot, setOptimization: (enabled: boolean) => { setCacheEnabled(enabled); engine.setOptimizationEnabled(enabled); } };
}

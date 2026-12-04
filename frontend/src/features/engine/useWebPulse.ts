import { useEffect, useSyncExternalStore } from 'react';
import { WebPulse } from '@webpulse/core';
import { API_URL } from '../../services/api';
const engine = new WebPulse({ probeUrl: `${API_URL}/api/network/ping` });
export function useWebPulse() {
  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  useEffect(() => { engine.start(); return () => engine.stop(); }, []);
  return { snapshot, setOptimization: (enabled: boolean) => engine.setOptimizationEnabled(enabled) };
}

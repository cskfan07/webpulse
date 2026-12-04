import type { NetworkSample, Prediction } from '../types/engine.js';

// Initial heuristic. Risk is an uncalibrated score, not a probability.
export function predictNetwork(samples: readonly NetworkSample[]): Prediction {
  const latest = samples.at(-1);
  if (!latest) return { state: 'warming-up', riskScore: null, trendMsPerSample: null, reason: 'Waiting for first probe.' };
  if (!latest.reachable) return {
    state: latest.browserOnline ? 'degrading' : 'offline', riskScore: 100, trendMsPerSample: null,
    reason: latest.browserOnline ? 'Application endpoint unreachable; cause may be network or server.' : 'Browser reports offline.',
  };
  const recent = samples.slice(-5).filter(s => s.reachable && s.responseMs !== null).map(s => s.responseMs as number);
  if (recent.length < 3) return { state: 'warming-up', riskScore: null, trendMsPerSample: null, reason: 'Collecting at least three reachable samples.' };
  const mean = recent.reduce((sum, value) => sum + value, 0) / recent.length;
  const trend = (recent.at(-1)! - recent[0]!) / (recent.length - 1);
  const failureRatio = samples.slice(-5).filter(s => !s.reachable).length / Math.min(samples.length, 5);
  const risk = Math.min(100, Math.round(Math.min(mean / 1000, 1) * 45 + Math.min(Math.max(trend, 0) / 150, 1) * 35 + failureRatio * 20));
  return {
    state: risk >= 35 ? 'degrading' : 'healthy', riskScore: risk, trendMsPerSample: Math.round(trend),
    reason: risk >= 35 ? 'Elevated response time, increasing trend or recent probe failures.' : 'Recent endpoint response times are within the initial risk threshold.',
  };
}

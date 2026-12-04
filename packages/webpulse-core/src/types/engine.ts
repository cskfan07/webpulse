export type NetworkState = 'warming-up' | 'healthy' | 'degrading' | 'offline';
export type ImageQuality = 'high' | 'low';
export interface NetworkSample {
  timestamp: number;
  reachable: boolean;
  browserOnline: boolean;
  responseMs: number | null;
}
export interface Prediction {
  state: NetworkState;
  riskScore: number | null;
  trendMsPerSample: number | null;
  reason: string;
}
export interface Strategy {
  imageQuality: ImageQuality;
  reason: string;
}
export interface EngineSnapshot {
  monitoring: boolean;
  optimizationEnabled: boolean;
  sampleCount: number;
  latestSample: NetworkSample | null;
  prediction: Prediction;
  proposedStrategy: Strategy;
  effectiveStrategy: Strategy;
}

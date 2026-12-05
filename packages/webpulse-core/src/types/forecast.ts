export type ForecastConfidence = 'low' | 'medium' | 'high';
export type ForecastHorizon = 5 | 10 | 15;
export interface ForecastPoint {
  horizonSeconds: ForecastHorizon;
  targetTimestamp: number;
  responseMs: number;
  degradationExpected: boolean;
  confidence: ForecastConfidence;
}
export interface ConnectivityForecast {
  issuedAt: number | null;
  points: readonly ForecastPoint[];
  confidence: ForecastConfidence | null;
  trendMsPerSecond: number | null;
  estimatedLeadSeconds: number | null;
  preventiveActionRecommended: boolean;
  reason: string;
}
export interface ForecastOutcomeCounts {
  truePositive: number;
  falsePositive: number;
  trueNegative: number;
  falseNegative: number;
  unobserved: number;
  pending: number;
}
export interface ForecastEvaluation {
  horizonSeconds: ForecastHorizon;
  counts: ForecastOutcomeCounts;
}

// Initial demo thresholds; validate against controlled traces before tuning.
export const DEGRADATION_RESPONSE_MS = 600;
export const FORECAST_HORIZONS = [5, 10, 15] as const;
export const FORECAST_WINDOW_MS = 30_000;
export const MAX_SAMPLE_GAP_MS = 10_000;
export const MAX_FORECAST_AGE_MS = 10_000;
export const OUTCOME_TOLERANCE_MS = 6_000;
export const MIN_FORECAST_SAMPLES = 4;
export const MIN_FORECAST_SPAN_MS = 6_000;

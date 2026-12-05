export interface TimedResponse { timestamp: number; responseMs: number }
export interface TimeTrend { slope: number; level: number; residualError: number; spanSeconds: number }

/** Time-aware exponential moving average; a long gap has more weight. */
export function exponentialMovingAverage(points: readonly TimedResponse[], timeConstantSeconds = 4): number {
  if (!points.length) throw new Error('At least one response is required');
  let average = points[0]!.responseMs;
  for (let index = 1; index < points.length; index++) {
    const point = points[index]!;
    const elapsed = Math.max(0, point.timestamp - points[index - 1]!.timestamp) / 1000;
    const weight = 1 - Math.exp(-elapsed / timeConstantSeconds);
    average += weight * (point.responseMs - average);
  }
  return average;
}

/** Fit against elapsed seconds, then smooth residuals without lagging a linear trend. */
export function fitTimeTrend(points: readonly TimedResponse[]): TimeTrend | null {
  if (points.length < 2) return null;
  const last = points.at(-1)!.timestamp;
  const xs = points.map(point => (point.timestamp - last) / 1000);
  const meanX = xs.reduce((sum, value) => sum + value, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.responseMs, 0) / points.length;
  const variance = xs.reduce((sum, x) => sum + (x - meanX) ** 2, 0);
  if (variance <= 0) return null;
  const slope = points.reduce((sum, point, index) => sum + (xs[index]! - meanX) * (point.responseMs - meanY), 0) / variance;
  const intercept = meanY - slope * meanX;
  const residuals = points.map((point, index) => ({ timestamp: point.timestamp, responseMs: point.responseMs - (intercept + slope * xs[index]!) }));
  return {
    slope,
    level: Math.max(0, intercept + exponentialMovingAverage(residuals)),
    residualError: Math.sqrt(residuals.reduce((sum, point) => sum + point.responseMs ** 2, 0) / points.length),
    spanSeconds: -xs[0]!,
  };
}

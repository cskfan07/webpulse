import { DEGRADATION_RESPONSE_MS, type ConnectivityForecast, type NetworkSample } from '@webpulse/core';

export function ForecastChart({ samples, forecast }: { samples: readonly NetworkSample[]; forecast: ConnectivityForecast }) {
  const latest = samples.at(-1);
  if (!latest) return <p className="fine-print">Waiting for the first endpoint measurement.</p>;
  const issuedAt = forecast.issuedAt ?? latest.timestamp;
  const recent = samples.filter(sample => sample.timestamp >= issuedAt - 30_000 && sample.timestamp <= issuedAt);
  const measured = recent.filter(sample => sample.reachable && sample.responseMs !== null);
  const unavailable = recent.filter(sample => !sample.reachable);
  const start = issuedAt - 30_000;
  const end = issuedAt + 15_000;
  const max = Math.max(DEGRADATION_RESPONSE_MS * 1.15, ...measured.map(sample => sample.responseMs!), ...forecast.points.map(point => point.responseMs)) * 1.05;
  const x = (time: number) => 34 + (time - start) / (end - start) * 246;
  const y = (response: number) => 107 - response / max * 93;
  // Break the measured line at unreachable probes or long gaps.
  let previous: NetworkSample | undefined;
  const observedPath = recent.map(sample => {
    if (!sample.reachable || sample.responseMs === null) { previous = undefined; return ''; }
    const command = previous && sample.timestamp - previous.timestamp <= 10_000 ? 'L' : 'M';
    previous = sample;
    return `${command}${x(sample.timestamp)} ${y(sample.responseMs)}`;
  }).join(' ');
  const forecastPath = latest.reachable && latest.responseMs !== null && forecast.points.length
    ? `M${x(issuedAt)} ${y(latest.responseMs)} ` + forecast.points.map(point => `L${x(point.targetTimestamp)} ${y(point.responseMs)}`).join(' ') : '';
  return <figure className="forecast-chart">
    <svg viewBox="0 0 292 148" role="img" aria-label="Measured endpoint response over the past 30 seconds and forecast for the next 15 seconds; values in milliseconds; unavailable samples marked separately">
      <rect x={x(issuedAt)} y="14" width={280-x(issuedAt)} height="93" fill="#a56a2420" />
      {[0, DEGRADATION_RESPONSE_MS].map(value => <g key={value}><path d={`M34 ${y(value)} H280`} stroke="#a7b4ac" strokeDasharray={value ? '3 3' : undefined}/><text x="30" y={y(value)+3} textAnchor="end">{value}</text></g>)}
      <path d={`M${x(issuedAt)} 14 V107`} stroke="#87988c" strokeDasharray="3 3"/>
      <path d={observedPath} fill="none" stroke="#176353" strokeWidth="2"/>
      {measured.map((sample, index) => <circle key={index} cx={x(sample.timestamp)} cy={y(sample.responseMs!)} r="2" fill="#176353"/>)}
      <path d={forecastPath} fill="none" stroke="#986019" strokeWidth="2" strokeDasharray="4 3"/>
      {forecast.points.map(point => <circle key={point.horizonSeconds} cx={x(point.targetTimestamp)} cy={y(point.responseMs)} r="2.5" fill="#986019"/>)}
      {unavailable.map((sample, index) => <g key={index} stroke="#a53e2b" strokeWidth="1.5"><path d={`M${x(sample.timestamp)-2.5} 112 l5 5 m-5 0 l5 -5`}/></g>)}
      <text x="34" y="138">−30s</text><text x={x(issuedAt)} y="138" textAnchor="middle">Last probe</text><text x="280" y="138" textAnchor="end">+15s</text>
      <text x="8" y="10">ms</text>
    </svg>
    <figcaption><span className="forecast-observed">Measured</span><span className="forecast-projected">Forecast</span><span className="forecast-unavailable">Unreachable</span></figcaption>
  </figure>;
}

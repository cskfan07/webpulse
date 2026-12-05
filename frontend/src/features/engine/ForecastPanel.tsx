import type { EngineSnapshot } from '@webpulse/core';
import { ForecastChart } from './ForecastChart';

export function ForecastPanel({ snapshot }: { snapshot: EngineSnapshot }) {
  const { forecast, forecastEvaluation, recentSamples } = snapshot;
  return <section className="forecast-panel" aria-label="Short-term connectivity forecast">
    <div className="forecast-heading"><h3>Connectivity outlook</h3><span>Next 15 s</span></div>
    <p className={forecast.preventiveActionRecommended ? 'forecast-warning' : 'forecast-description'}>
      {forecast.preventiveActionRecommended ? `Degradation estimated in ~${forecast.estimatedLeadSeconds} s` : forecast.reason}
    </p>
    <ForecastChart samples={recentSamples} forecast={forecast}/>
    {forecast.points.length > 0 && <div className="forecast-horizons">
      {forecast.points.map(point => <div key={point.horizonSeconds}><span>+{point.horizonSeconds}s</span><strong>{point.responseMs} ms</strong><small>{point.confidence} confidence</small><small className={point.degradationExpected ? 'forecast-alert' : ''}>{point.degradationExpected ? 'Degraded' : 'Below threshold'}</small></div>)}
    </div>}
    <p className="fine-print">Forecast from last probe; 600 ms demo threshold. Confidence is a heuristic, not a probability. Sudden outages without warning cannot be forecast reliably.</p>
    <details className="forecast-evaluation">
      <summary>Forecast outcomes · this session</summary>
      <div className="forecast-outcomes">
        {forecastEvaluation.map(({horizonSeconds, counts}) => {
          const total = counts.truePositive + counts.trueNegative + counts.falsePositive + counts.falseNegative;
          return <div key={horizonSeconds}><strong>+{horizonSeconds}s</strong><span>{counts.truePositive + counts.trueNegative}/{total} correct</span><span>{counts.falsePositive} false alarms · {counts.falseNegative} missed</span><span>{counts.pending} pending · {counts.unobserved} unobserved</span></div>;
        })}
      </div>
      <p className="fine-print">Scored against the first probe at or within 6 s after each target. These are overlapping session observations, not independent benchmark trials; optimization can affect the measured outcome.</p>
    </details>
  </section>;
}

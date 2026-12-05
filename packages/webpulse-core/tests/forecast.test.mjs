import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecastConnectivity } from '../dist/prediction/ConnectivityForecaster.js';
import { ForecastEvaluator } from '../dist/prediction/ForecastEvaluator.js';
import { exponentialMovingAverage, fitTimeTrend } from '../dist/prediction/TimeTrend.js';
import { predictNetwork } from '../dist/prediction/PredictionEngine.js';
import { planResources } from '../dist/planning/ResourcePlanner.js';
import { OptimizationController } from '../dist/controller/OptimizationController.js';
import { WebPulse } from '../dist/index.js';
const sample = (timestamp, responseMs, browserOnline = true) => ({ timestamp, responseMs, reachable: responseMs !== null, browserOnline });
const trace = (values, times = values.map((_, i) => i * 2000)) => values.map((value, i) => sample(times[i], value));
const forecast = samples => forecastConnectivity(samples, samples.at(-1).timestamp);
const rising = () => trace([40,100,160,220,280]);

test('time-aware EMA handles unequal intervals and the trend fit uses real timestamps', () => {
  const points = trace([20,60,160], [0,2000,7000]);
  const fit = fitTimeTrend(points);
  assert.ok(Math.abs(fit.slope - 20) < 1e-9);
  assert.ok(Math.abs(fit.level - 160) < 1e-9);
  assert.ok(fit.residualError < 1e-9);
  assert.equal(fitTimeTrend(trace([10,20], [0,0])), null);
  const short = exponentialMovingAverage(trace([0,100], [0,1000]));
  const long = exponentialMovingAverage(trace([0,100], [0,8000]));
  assert.ok(long > short && long < 100);
});
test('predictive trigger occurs before current heuristic and observed threshold degrade', () => {
  const samples = rising(); const result = forecast(samples);
  assert.equal(predictNetwork(samples).state, 'healthy');
  assert.deepEqual(result.points.map(p => p.horizonSeconds), [5,10,15]);
  assert.deepEqual(result.points.map(p => p.responseMs), [430,580,730]);
  assert.deepEqual(result.points.map(p => p.targetTimestamp), [13000,18000,23000]);
  assert.equal(result.estimatedLeadSeconds, 11);
  assert.equal(result.preventiveActionRecommended, true);
  assert.equal(result.points[2].confidence, 'medium');
});
test('stable network does not cause preventive intervention', () => {
  const result = forecast(trace([40,40,40,40,40,40], [0,4000,8000,12000,16000,20000]));
  assert.equal(result.confidence, 'high');
  assert.equal(result.preventiveActionRecommended, false);
  assert.deepEqual(result.points.map(p => p.responseMs), [40,40,40]);
});
test('noisy rising trace suppresses low-confidence preventive triggers', () => {
  const result = forecast(trace([10,350,15,520,300,580]));
  assert.ok(result.points.some(p => p.degradationExpected));
  assert.equal(result.confidence, 'low');
  assert.equal(result.preventiveActionRecommended, false);
});
test('insufficient data, duplicate timestamps, stale probes and gaps cannot produce a forecast', () => {
  assert.equal(forecast(trace([20,40,60])).points.length,0);
  assert.equal(forecast(trace([20,40,60,80],[0,0,0,0])).points.length,0);
  assert.equal(forecastConnectivity(rising(), 19000).points.length,0);
  assert.equal(forecast(trace([20,40,60,80],[0,2000,4000,20000])).points.length,0);
  assert.equal(forecast(trace([20,40,60,80],[0,1,2,3])).points.length,0);
});
test('outage invalidates forecast and recovery needs fresh contiguous samples', () => {
  const samples = [...rising(), sample(10000,null,false)];
  assert.equal(forecast(samples).points.length,0);
  assert.equal(forecast([...samples,sample(12000,20)]).points.length,0);
  assert.equal(forecast([...samples,sample(12000,20),sample(14000,20),sample(16000,20),sample(18000,20)]).points.length,3);
});
test('preventive image proposal passes through the existing intervention gate', () => {
  const samples = rising(); const current = predictNetwork(samples);
  const proposed = planResources(current, forecast(samples));
  assert.equal(planResources(current).imageQuality,'high');
  assert.equal(proposed.imageQuality,'low');
  const controller = new OptimizationController();
  assert.equal(controller.effective(proposed).imageQuality,'high');
  controller.setEnabled(true); assert.equal(controller.effective(proposed).imageQuality,'low');
  controller.setEnabled(false); assert.equal(controller.effective(proposed).imageQuality,'high');
});
test('outcome tracker scores each horizon once without using early observations', () => {
  const evaluator = new ForecastEvaluator(); const issued = forecast(rising());
  evaluator.record(issued); evaluator.record(issued);
  evaluator.observe(sample(12999,100));
  assert.deepEqual(evaluator.getSummary().map(x => x.counts.pending),[1,1,1]);
  evaluator.observe(sample(13000,100));
  evaluator.observe(sample(18000,800));
  evaluator.observe(sample(23000,900));
  evaluator.observe(sample(25000,900));
  const [five,ten,fifteen] = evaluator.getSummary().map(x=>x.counts);
  assert.equal(five.trueNegative,1); assert.equal(ten.falseNegative,1); assert.equal(fifteen.truePositive,1);
  assert.deepEqual([five.pending,ten.pending,fifteen.pending],[0,0,0]);
});
test('missing observations are unobserved, not counted as correct forecasts', () => {
  const evaluator = new ForecastEvaluator(); evaluator.record(forecast(rising()));
  evaluator.observe(sample(20000,50));
  assert.equal(evaluator.getSummary()[0].counts.unobserved,1);
  evaluator.observe(sample(23000,50));
  assert.equal(evaluator.getSummary()[2].counts.falsePositive,1);
  evaluator.record(forecast(trace([40,100,160,220,280],[30000,32000,34000,36000,38000])));
  evaluator.finishPending();
  assert.ok(evaluator.getSummary().every(x=>x.counts.pending===0 && x.counts.unobserved>=1));
});
test('engine forecasts and retains evaluation history independently of intervention state', async () => {
  const realNow = Date.now; let time = 100000;
  const engine = new WebPulse({probeUrl:'https://example.test/ping',intervalMs:10,isOnline:()=>true,isHidden:()=>false,fetcher:async()=>{time+=2000;return new Response(null,{status:204});}});
  Date.now = () => time;
  const waitFor = async predicate => { const deadline=realNow()+2000; while(!predicate()){ if(realNow()>deadline) throw new Error('Timed out'); await new Promise(r=>setTimeout(r,5)); } };
  try {
    engine.start(); await waitFor(()=>engine.getSnapshot().forecast.points.length===3);
    const before=engine.getSnapshot();
    assert.equal(before.optimizationEnabled,false);
    engine.setOptimizationEnabled(true);
    assert.deepEqual(engine.getSnapshot().forecastEvaluation,before.forecastEvaluation);
    assert.equal(engine.getSnapshot().forecast.issuedAt,before.forecast.issuedAt);
    engine.setOptimizationEnabled(false);
    await waitFor(()=>engine.getSnapshot().forecastEvaluation.some(x=>x.counts.trueNegative>0));
    assert.equal(engine.getSnapshot().monitoring,true);
    engine.stop(); assert.equal(engine.getSnapshot().forecast.points.length,0);
  } finally { engine.stop(); Date.now=realNow; }
});

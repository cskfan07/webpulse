import test from 'node:test';
import assert from 'node:assert/strict';
import { modes, workload, summarize, percentile, aggregate, comparison, observedTransitions } from '../scripts/benchmark/metrics.mjs';
import { renderReport } from '../scripts/benchmark/report.mjs';
import { scenarios } from '../scripts/network-profiles.mjs';

test('fixed foreground workload is mode-independent and leaves deadline before end',()=>{
  assert.equal(modes.length,5);
  for(const profile of Object.values(scenarios)){
    const tasks=workload(profile.duration);assert.deepEqual(tasks,workload(profile.duration));
    assert.ok(tasks.length>0);assert.ok(tasks.at(-1).at+8<profile.duration);assert.ok(tasks.some(t=>t.kind==='media'));assert.ok(tasks.some(t=>t.kind==='search'));
  }
});
test('failed tasks are counted but do not bias successful-task latency; missing data stays null',()=>{
  const m=summarize([{ok:true,durationMs:2,quality:'low'},{ok:true,durationMs:20,location:'browser'},{ok:false,durationMs:8000}]);
  assert.equal(m.failed,1);assert.equal(m.p95SuccessfulMs,20);assert.equal(m.lowQualityViews,1);assert.equal(m.localQueries,1);assert.equal(m.medianAllMs,20);
  assert.equal(summarize([]).completionPct,null);assert.equal(summarize([{ok:false,durationMs:1}]).medianSuccessfulMs,null);assert.equal(percentile([],0.95),null);
});
test('aggregate includes all response body bytes and signed differences without hiding regressions',()=>{
  const data=aggregate([{mode:'native',tasks:[{ok:true,durationMs:10}],proxy:{payloadBytes:100,requests:1,blocked:0}},{mode:'predictive',tasks:[{ok:false,durationMs:20}],proxy:{payloadBytes:150,requests:2,blocked:1}}]);
  assert.equal(data[1].meanBlocked,1);assert.deepEqual(comparison(...data),{bodyReductionPct:-50,completionChangePoints:-100,medianSuccessfulReductionPct:null});
});
test('report escapes text and labels successful-only metric and missing outcomes',()=>{
  const html=renderReport({scenario:'<script>bad</script>',repeats:1,createdAt:'now',scope:'scope',summary:[],comparisons:[],runs:[]});
  assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('conditional on success'));
});

test('sampled transition lead and recovery keep unobserved outcomes null',()=>{
  const samples=[{elapsedMs:0,reachable:true,responseMs:200,warning:true},{elapsedMs:5000,reachable:true,responseMs:650,warning:false},{elapsedMs:9000,reachable:false,responseMs:null},{elapsedMs:15000,reachable:true,responseMs:40,warning:false},{elapsedMs:20000,reachable:false,responseMs:null}];
  const result=observedTransitions(samples);
  assert.equal(result.length,2);assert.equal(result[0].observedLeadMs,5000);assert.equal(result[0].observedIncidentDurationMs,10000);assert.equal(result[1].observedLeadMs,null);assert.equal(result[1].observedRecoveryMs,null);
});

test('engine-state and threshold lead times remain distinct; warming-up is not healthy recovery',()=>{
  const samples=[{elapsedMs:29212,reachable:true,responseMs:457,state:'healthy',warning:true},{elapsedMs:34324,reachable:true,responseMs:583,state:'degrading',warning:true},{elapsedMs:36957,reachable:true,responseMs:631,state:'degrading',warning:false},{elapsedMs:38962,reachable:false,responseMs:null,state:'degrading',warning:false},{elapsedMs:59055,reachable:true,responseMs:52,state:'warming-up',warning:false},{elapsedMs:63168,reachable:true,responseMs:51,state:'healthy',warning:false}];
  const [threshold]=observedTransitions(samples);const [engine]=observedTransitions(samples,600,'engine-state');
  assert.equal(threshold.observedLeadMs,7745);assert.equal(engine.observedLeadMs,5112);
  assert.equal(threshold.observedRecoveryMs,59055);assert.equal(engine.observedRecoveryMs,63168);
});
test('aggregate separates task type, preserves unknown category bytes for old reports',()=>{
  const [row]=aggregate([{mode:'native',tasks:[{kind:'search',ok:true,durationMs:2},{kind:'media',ok:false,durationMs:5}],proxy:{payloadBytes:10,requests:2,blocked:1}}]);
  assert.equal(row.byKind.search.medianSuccessfulMs,2);assert.equal(row.byKind.media.completionPct,0);assert.equal(row.meanBodyBytesByCategory.bandwidth,null);
});

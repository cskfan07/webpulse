import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebPulse } from '../dist/index.js';
import { predictNetwork } from '../dist/prediction/PredictionEngine.js';
import { OptimizationController } from '../dist/controller/OptimizationController.js';
const sample = ms => ({ timestamp: Date.now(), reachable: true, browserOnline: true, responseMs: ms });
const waitFor = async predicate => {
  const deadline = Date.now() + 2000;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('Timed out'); await new Promise(r => setTimeout(r, 10)); }
};
test('warm-up is explicitly unknown', () => assert.equal(predictNetwork([sample(30)]).riskScore, null));
test('rising response time triggers initial degradation heuristic', () => assert.equal(predictNetwork([100,250,450,800].map(sample)).state,'degrading'));
test('stable response times are healthy', () => assert.equal(predictNetwork([30,32,31].map(sample)).state,'healthy'));
test('backend outage is distinguished from browser offline', () => {
  assert.equal(predictNetwork([{...sample(0),reachable:false,responseMs:null}]).state,'degrading');
  assert.equal(predictNetwork([{...sample(0),reachable:false,browserOnline:false,responseMs:null}]).state,'offline');
});
test('execution gate applies and removes low quality without altering proposal', () => {
  const controller = new OptimizationController();
  const proposal = {imageQuality:'low',reason:'risk'};
  assert.equal(controller.effective(proposal).imageQuality,'high');
  controller.setEnabled(true); assert.equal(controller.effective(proposal).imageQuality,'low');
  controller.setEnabled(false); assert.equal(controller.effective(proposal).imageQuality,'high');
  assert.equal(proposal.imageQuality,'low');
});
test('monitoring continues in both switch states, history preserved, teardown stops probes', async () => {
  let calls = 0;
  const engine = new WebPulse({probeUrl:'https://example.test/ping', intervalMs:20, fetcher:async()=>{calls++;return new Response('',{status:503});},isOnline:()=>true});
  try {
    engine.start(); await waitFor(()=>engine.getSnapshot().sampleCount>=2);
    assert.equal(engine.getSnapshot().effectiveStrategy.imageQuality,'high');
    assert.equal(engine.getSnapshot().proposedStrategy.imageQuality,'low');
    const before = engine.getSnapshot().sampleCount;
    engine.setOptimizationEnabled(true);
    assert.equal(engine.getSnapshot().sampleCount,before);
    assert.equal(engine.getSnapshot().effectiveStrategy.imageQuality,'low');
    await waitFor(()=>engine.getSnapshot().sampleCount>before);
    engine.setOptimizationEnabled(false);
    assert.equal(engine.getSnapshot().effectiveStrategy.imageQuality,'high');
    const after = engine.getSnapshot().sampleCount;
    await waitFor(()=>engine.getSnapshot().sampleCount>after);
    engine.stop(); const stopped = calls; await new Promise(r=>setTimeout(r,60)); assert.equal(calls,stopped);
  } finally { engine.stop(); }
});

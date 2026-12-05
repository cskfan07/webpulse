import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebPulse } from '../dist/index.js';
import { summarizeSignals, responseTrend } from '../dist/signals/NetworkSignals.js';
import { observeResource } from '../dist/monitoring/PassiveResourceMonitor.js';
import { chooseProbeInterval } from '../dist/monitoring/ProbePolicy.js';
import { measureBandwidth, BANDWIDTH_PROBE_BYTES, BANDWIDTH_PROBE_INTERVAL_MS } from '../dist/monitoring/BandwidthProbe.js';

import { NetworkMonitor } from '../dist/monitoring/NetworkMonitor.js';

const sample = (timestamp, responseMs, browserOnline = true) => ({ timestamp, responseMs, browserOnline, reachable: responseMs !== null });
const origin = 'https://store.example';
const resource = (overrides = {}) => ({ name: `${origin}/media/laptop.webp`, responseStart: 20, responseEnd: 40, duration: 40, transferSize: 4300, encodedBodySize: 4000, responseStatus: 200, ...overrides });
const bandwidth = (timestamp) => ({ timestamp, mbps: 4, source: 'active-probe', bytes: BANDWIDTH_PROBE_BYTES });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate) {
  const deadline = Date.now() + 3000;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('Timed out'); await sleep(5); }
}

test('time-normalized trend handles irregular probe spacing', () => {
  assert.equal(responseTrend([sample(1000, 20), sample(3000, 60), sample(8000, 160)]), 20);
  assert.equal(responseTrend([sample(1000, 20), sample(1000, 60), sample(1000, 160)]), null);
});
test('rolling signal window excludes stale samples, preserves unknown and reports failure rate', () => {
  const signals = summarizeSignals([sample(1000, 900), sample(70000, 20), sample(71000, 40), sample(72000, null)], [], [bandwidth(1000)], 5000, 72000);
  assert.equal(signals.meanResponseMs, 30);
  assert.equal(signals.responseVariationMs, 10);
  assert.equal(signals.probeFailureRate, 1 / 3);
  assert.equal(signals.bandwidth, null);
  assert.equal(signals.trendMsPerSecond, null);
  assert.equal(summarizeSignals([], [], [], 5000, 72000).probeFailureRate, null);
});
test('passive resource observations estimate transferred body rate without retaining URL', () => {
  const observation = observeResource(resource(), origin, 1000);
  assert.equal(observation.bandwidth.mbps, 1.6);
  assert.equal(observation.timestamp, 1040);
  assert.equal(observation.transferredBytes, 4300);
  assert.equal('name' in observation, false);
});
test('cached, restricted, short and failed resource transfers do not create throughput estimates', () => {
  for (const overrides of [{transferSize:0}, {responseStart:0}, {responseEnd:22}, {responseStatus:304}, {responseStatus:503}, {transferSize:300}]) {
    assert.equal(observeResource(resource(overrides), origin, 1000).bandwidth, null);
  }
  assert.equal(observeResource(resource({transferSize:0,responseStatus:0}), origin, 1000).status, null);
});
test('passive scope excludes external origins, probes, credentials and private API routes', () => {
  for (const url of ['https://other.example/media/item', `${origin}/api/account`, `${origin}/api/cart`, `${origin}/api/orders`, `${origin}/api/network/bandwidth`, `${origin}/api/products-private`]) {
    assert.equal(observeResource(resource({name:url}), origin, 1000), null);
  }
});
test('resource HTTP failures use only exposed status codes; fresh bandwidth expires or is hidden on failure', () => {
  const resources = [observeResource(resource(), origin, 1000), observeResource(resource({responseStatus:503}), origin, 1000), observeResource(resource({responseStatus:0}), origin, 1000)];
  const signals = summarizeSignals([sample(2000, 20)], resources, [bandwidth(1000)], 5000, 2000);
  assert.equal(signals.resourceCount, 3);
  assert.equal(signals.resourceStatusCount, 2);
  assert.equal(signals.resourceFailureCount, 1);
  assert.equal(signals.bandwidth.mbps, 4);
  assert.equal(summarizeSignals([sample(2000,null)], resources, [bandwidth(1000)], 5000, 2000).bandwidth, null);
  assert.equal(summarizeSignals([sample(65000,20)], resources, [bandwidth(1000)], 5000, 65000).bandwidth, null);
});
test('probe cadence adapts to stability, instability, endpoint failure and hidden tabs', () => {
  const stable = [sample(0,30),sample(1000,40),sample(2000,35)];
  assert.equal(chooseProbeInterval(stable,false),5000);
  assert.equal(chooseProbeInterval(stable,true),15000);
  assert.equal(chooseProbeInterval([sample(0,30),sample(1000,40),sample(2000,150)],false),2000);
  assert.equal(chooseProbeInterval([sample(2000,null,false)],false),5000);
  assert.equal(chooseProbeInterval([sample(2000,null)],false),5000);
});
test('active throughput rejects unexpected payloads and aborted measurements', async () => {
  const controller = new AbortController();
  const invalid = async () => new Response(new Uint8Array(1), { headers: {'content-length':'1'} });
  assert.equal(await measureBandwidth(`${origin}/api/network/bandwidth`,invalid,controller.signal),null);
  const valid = async () => { await sleep(5); return new Response(new Uint8Array(BANDWIDTH_PROBE_BYTES), {headers:{'content-length':String(BANDWIDTH_PROBE_BYTES)}}); };
  const result = await measureBandwidth(`${origin}/api/network/bandwidth`,valid,controller.signal);
  assert.equal(result.bytes,BANDWIDTH_PROBE_BYTES);
  assert.ok(result.mbps > 0);
  controller.abort();
  assert.equal(await measureBandwidth(`${origin}/api/network/bandwidth`,valid,controller.signal),null);
});
test('bandwidth probe runs at most once during warm stable monitoring in both intervention states', async () => {
  let calls = 0;
  const engine = new WebPulse({probeUrl:`${origin}/api/network/ping`,bandwidthProbeUrl:`${origin}/api/network/bandwidth`,intervalMs:10,isOnline:()=>true,isHidden:()=>false,fetcher:async url => {
    if (url.endsWith('/bandwidth')) { calls++; await sleep(5); return new Response(new Uint8Array(BANDWIDTH_PROBE_BYTES),{headers:{'content-length':String(BANDWIDTH_PROBE_BYTES)}}); }
    return new Response(null,{status:204});
  }});
  try {
    engine.start(); await waitFor(()=>engine.getSnapshot().signals.bandwidth !== null);
    assert.equal(engine.getSnapshot().optimizationEnabled,false);
    engine.setOptimizationEnabled(true); await waitFor(()=>engine.getSnapshot().sampleCount >= 6);
    assert.equal(calls,1);
    assert.ok(engine.getSnapshot().signals.bandwidth.mbps > 0);
  } finally { engine.stop(); }
});
test('offline monitoring records state but does not make probe requests', async () => {
  let calls = 0;
  const engine = new WebPulse({probeUrl:`${origin}/api/network/ping`,bandwidthProbeUrl:`${origin}/api/network/bandwidth`,intervalMs:10,isOnline:()=>false,fetcher:async()=>{calls++; return new Response(null,{status:204});}});
  try {
    engine.start(); await waitFor(()=>engine.getSnapshot().sampleCount>=3);
    assert.equal(calls,0);
    assert.equal(engine.getSnapshot().prediction.state,'offline');
    assert.equal(engine.getSnapshot().signals.probeFailureRate,1);
  } finally { engine.stop(); }
});

test('compact probe is bounded to 4 KiB and fresh passive throughput suppresses active bandwidth requests',async()=>{
  assert.equal(BANDWIDTH_PROBE_BYTES,4096);assert.equal(BANDWIDTH_PROBE_INTERVAL_MS,120000);
  let calls=0,samples=0,fresh=true;
  const monitor=new NetworkMonitor({probeUrl:`${origin}/api/network/ping`,bandwidthProbeUrl:`${origin}/api/network/bandwidth`,intervalMs:10,isOnline:()=>true,isHidden:()=>false,fetcher:async url=>{
    if(url.endsWith('/bandwidth')){calls++;await sleep(5);return new Response(new Uint8Array(BANDWIDTH_PROBE_BYTES),{headers:{'content-length':String(BANDWIDTH_PROBE_BYTES)}});}
    return new Response(null,{status:204});
  }});
  try{monitor.start(()=>samples++,()=>{},()=>fresh);await waitFor(()=>samples>=6);assert.equal(calls,0);
    fresh=false;await waitFor(()=>calls===1);await waitFor(()=>samples>=12);assert.equal(calls,1);
  }finally{monitor.stop();}
});

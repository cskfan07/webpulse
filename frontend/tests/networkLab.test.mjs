import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import { createLab } from '../scripts/network-lab.mjs';
import { profileAt, scenarios } from '../scripts/network-profiles.mjs';

test('scenario profiles are repeatable, have warm-up, bounded outages and return to healthy', () => {
  for (const [id,s] of Object.entries(scenarios)) {
    assert.deepEqual(profileAt(id,0),profileAt('stable',0));
    assert.deepEqual(profileAt(id,s.duration),profileAt('stable',0));
    assert.deepEqual(profileAt(id,23),profileAt(id,23));
  }
  assert.ok(profileAt('gradual',30).delayMs > profileAt('gradual',20).delayMs);
  assert.ok(profileAt('gradual',30).kbps < profileAt('gradual',20).kbps);
  assert.equal(profileAt('sudden',14).blocked,false);
  assert.equal(profileAt('sudden',15).blocked,true);
  assert.equal(profileAt('sudden',35).blocked,false);
  assert.equal(profileAt('recovery',38).blocked,true);
  assert.equal(profileAt('recovery',55).blocked,false);
  assert.notEqual(profileAt('unstable',11).delayMs,profileAt('unstable',14).delayMs);
});
async function fixture(t) {
  let clock = 0; const calls = [];
  const upstream = http.createServer((req,res) => {
    calls.push({path:req.url,method:req.method,cookie:req.headers.cookie,origin:req.headers.origin});
    if (req.url === '/api/network/ping') { res.writeHead(204);res.end(); return; }
    if (req.url === '/api/products?wp_encoding=gzip') {
      const body = gzipSync(JSON.stringify({name:'PulseBook'}));
      res.writeHead(200,{'content-type':'application/json','content-encoding':'gzip','content-length':body.length,'x-wp-test':'preserved'});res.end(body);return;
    }
    req.resume();res.writeHead(200,{'content-type':'application/octet-stream','content-length':'2048','set-cookie':'test=ok; Path=/api; HttpOnly'});res.end(Buffer.alloc(2048,7));
  });
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const lab = createLab({upstreamPort:upstream.address().port,now:()=>clock});
  lab.listen(0,'127.0.0.1');await once(lab,'listening');
  t.after(()=>{lab.closeAllConnections();upstream.closeAllConnections();lab.close();upstream.close();});
  const base = `http://127.0.0.1:${lab.address().port}`;
  const control = (path) => fetch(base+'/__webpulse_lab/'+path,{method:'POST',headers:{origin:base,'x-webpulse-lab':'control'}});
  return {base,control,calls,lab,at:s=>{clock=s*1000;},status:async()=>await (await fetch(base+'/__webpulse_lab/status')).json()};
}
test('real proxy delays request dispatch, preserves gzip metadata and records forwarded body bytes',async t=>{
  const f=await fixture(t); assert.equal((await f.control('start?scenario=gradual')).status,200);
  f.at(20); const start=performance.now();
  const response=await fetch(f.base+'/api/products?wp_encoding=gzip');
  assert.deepEqual(await response.json(),{name:'PulseBook'});
  assert.ok(performance.now()-start>=210,'injected latency must affect actual fetch');
  assert.equal(response.headers.get('x-wp-test'),'preserved');
  assert.equal(response.headers.get('cache-control'),'no-store');
  const s=await f.status();assert.equal(s.counts.requests,1);assert.equal(s.counts.completed,1);assert.equal(s.counts.payloadBytes,Number(response.headers.get('content-length')));
});
test('body cap paces actual transfer; private cookie and origin are preserved',async t=>{
  const f=await fixture(t);await f.control('start?scenario=unstable');f.at(11);
  const start=performance.now();const response=await fetch(f.base+'/api/cart',{headers:{cookie:'session=demo',origin:f.base}});
  assert.equal((await response.arrayBuffer()).byteLength,2048);
  assert.ok(performance.now()-start>=135,'80ms delay plus 74ms transfer cap');
  assert.equal(f.calls[0].cookie,'session=demo');assert.equal(f.calls[0].origin,f.base);
  assert.match(response.headers.get('set-cookie'),/HttpOnly/);
});
test('outage blocks new requests before server dispatch, controls remain reachable, recovery works',async t=>{
  const f=await fixture(t);await f.control('start?scenario=recovery');f.at(40);
  await assert.rejects(fetch(f.base+'/api/network/ping'));
  assert.equal(f.calls.length,0);assert.ok((await f.status()).counts.blocked>=1);
  f.at(56);assert.equal((await fetch(f.base+'/api/network/ping')).status,204);assert.equal(f.calls.length,1);
  await f.control('stop');const s=await f.status();assert.equal(s.running,false);assert.equal(s.profile.delayMs,0);
  f.at(90);assert.equal((await f.status()).elapsedSeconds,56);
});
test('control rejects cross-origin writes, unknown scenarios and nonlocal host',async t=>{
  const f=await fixture(t);
  const r=await fetch(f.base+'/__webpulse_lab/start?scenario=stable',{method:'POST',headers:{origin:'https://example.org','x-webpulse-lab':'control'}});assert.equal(r.status,403);
  assert.equal((await f.control('start?scenario=missing')).status,400);
  const status=await f.status();assert.equal(status.id,null);
  const code=await new Promise((resolve,reject)=>http.get(f.base+'/__webpulse_lab/status',{headers:{host:'example.org'}},r=>{r.resume();resolve(r.statusCode);}).on('error',reject));assert.equal(code,403);
});
test('aborted delayed request never reaches upstream',{timeout:5000},async t=>{
  const f=await fixture(t);await f.control('start?scenario=gradual');f.at(59);
  // Observe actual proxy admission before cancelling. A fixed client-side
  // timeout can expire before the request arrives on a busy machine.
  const admitted=once(f.lab,'request');
  const client=http.get(f.base+'/api/products');
  t.after(()=>client.destroy());
  const cancelled=once(client,'error');
  const [request]=await admitted;assert.equal(request.url,'/api/products');
  client.destroy(new Error('Intentional test cancellation'));
  assert.match((await cancelled)[0].message,/Intentional test cancellation/);
  // Cross the original admission delay to catch any late upstream dispatch.
  await new Promise(r=>setTimeout(r,profileAt('gradual',59).delayMs+100));
  assert.equal(f.calls.length,0);
  const {counts}=await f.status();
  assert.equal(counts.requests,1);assert.equal(counts.failed,1);assert.equal(counts.completed,0);
  assert.equal(counts.byCategory.catalog.failed,1);
});

test('category counters reconcile actual encoded response bodies and blocked requests',async t=>{
  const f=await fixture(t);await f.control('start?scenario=recovery');
  for(const path of ['/api/network/ping','/api/network/bandwidth','/api/products','/media/example.svg','/api/cart']) await (await fetch(f.base+path)).arrayBuffer();
  f.at(40);await assert.rejects(fetch(f.base+'/api/products?search=private'));
  const {counts}=await f.status();const categories=Object.values(counts.byCategory);
  for(const key of ['requests','blocked','completed','failed','payloadBytes']) assert.equal(categories.reduce((sum,c)=>sum+c[key],0),counts[key]);
  assert.equal(counts.byCategory.ping.payloadBytes,0);assert.equal(counts.byCategory.bandwidth.payloadBytes,2048);
  assert.equal(counts.byCategory.catalog.requests,2);assert.equal(counts.byCategory.catalog.blocked,1);
  assert.equal(counts.byCategory.media.payloadBytes,2048);assert.equal(counts.byCategory.other.requests,1);
  assert.ok(!JSON.stringify(counts).includes('private'));
});

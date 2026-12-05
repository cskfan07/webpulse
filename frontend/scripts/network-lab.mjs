import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { scenarios, profileAt } from './network-profiles.mjs';

const HOP = new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
function cleanHeaders(headers) {
  const nominated = String(headers.connection ?? '').toLowerCase().split(',').map(v => v.trim());
  return Object.fromEntries(Object.entries(headers).filter(([k,v]) => v !== undefined && !HOP.has(k) && !nominated.includes(k)));
}
const mime = { html:'text/html; charset=utf-8', js:'text/javascript; charset=utf-8', css:'text/css; charset=utf-8', svg:'image/svg+xml', webp:'image/webp', png:'image/png', woff2:'font/woff2' };
function json(res, status, body) { if (!res.destroyed) { res.writeHead(status, {'content-type':'application/json','cache-control':'no-store'}); res.end(JSON.stringify(body)); } }
const newCounts = () => ({ requests:0, blocked:0, completed:0, failed:0, payloadBytes:0,
  byCategory:Object.fromEntries(['ping','bandwidth','catalog','media','other'].map(key=>[key,{requests:0,blocked:0,completed:0,failed:0,payloadBytes:0}])) });
function requestCategory(path) {
  if (path === '/api/network/ping') return 'ping';
  if (path === '/api/network/bandwidth') return 'bandwidth';
  if (/^\/api\/(products|categories)(\/|$)/.test(path)) return 'catalog';
  if (path.startsWith('/media/')) return 'media';
  return 'other';
}
/** Local demonstration only. Delay before upstream dispatch; rate cap per response, not a shared WAN link. */
export function createLab({ upstreamPort = 8000, dist = fileURLToPath(new URL('../dist', import.meta.url)), now = () => performance.now() } = {}) {
  let run = null;
  const state = () => {
    const elapsed = run ? Math.max(0,(now()-run.started)/1000) : 0;
    const running = Boolean(run && elapsed < scenarios[run.scenario].duration && !run.stopped);
    const seconds = run ? Math.min(run.stoppedAt ?? elapsed, scenarios[run.scenario].duration) : 0;
    return { id:run?.id ?? null, scenario:run?.scenario ?? null, running, elapsedSeconds:seconds, durationSeconds:run ? scenarios[run.scenario].duration : 0, profile:running ? profileAt(run.scenario,elapsed) : {delayMs:0,kbps:null,blocked:false}, counts:run?.counts ?? newCounts() };
  };
  const server = http.createServer(async (req,res) => {
    const host = req.headers.host ?? '';
    if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(host) || !req.url?.startsWith('/') || req.url.startsWith('//')) return json(res,403,{detail:'Local lab only'});
    const url = new URL(req.url,`http://${host}`);
    if (url.pathname.startsWith('/__webpulse_lab/')) {
      if (req.method === 'GET' && url.pathname === '/__webpulse_lab/status') return json(res,200,state());
      if (req.method !== 'POST' || req.headers.origin !== `http://${host}` || req.headers['x-webpulse-lab'] !== 'control') return json(res,403,{detail:'Untrusted lab control'});
      if (url.pathname === '/__webpulse_lab/start') {
        const id = url.searchParams.get('scenario');
        if (!Object.hasOwn(scenarios,id)) return json(res,400,{detail:'Unknown scenario'});
        run = {id:randomUUID(),scenario:id,started:now(),stopped:false,counts:newCounts()};
        return json(res,200,state());
      }
      if (url.pathname === '/__webpulse_lab/stop') {
        if (run && !run.stopped) { run.stoppedAt = state().elapsedSeconds; run.stopped = true; }
        return json(res,200,state());
      }
      return json(res,404,{detail:'Unknown control'});
    }
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/media/')) {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      if (!['index.html','favicon.svg','webpulse-sw.js'].includes(name) && !/^assets\/[\w.-]+\.(js|css|woff2|svg|png|webp)$/.test(name)) return json(res,404,{detail:'Not found'});
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res,405,{detail:'Method not allowed'});
      try { const body = await readFile(resolve(dist,name)); res.writeHead(200,{'content-type':mime[name.split('.').at(-1)],'content-length':body.length,'cache-control':'no-store'}); res.end(req.method === 'HEAD' ? undefined : body); }
      catch { json(res,404,{detail:'Build unavailable. Build with VITE_NETWORK_LAB=1 first.'}); }
      return;
    }
    const current = state(); const counts = current.running ? run.counts : null;
    const category = counts?.byCategory[requestCategory(url.pathname)];
    const count = (key, amount=1) => { if (counts) { counts[key]+=amount; category[key]+=amount; } };
    count('requests');
    if (current.profile.blocked) { count('blocked'); req.resume(); res.destroy(); return; }
    const controller = new AbortController(); const signal = controller.signal;
    const abort = () => controller.abort(); res.once('close',abort); req.once('aborted',abort);
    let upstream;
    try {
      if (current.profile.delayMs) await sleep(current.profile.delayMs,undefined,{signal});
      const headers = cleanHeaders(req.headers);
      delete headers['if-none-match']; delete headers['if-modified-since']; delete headers['range'];
      headers.host = `127.0.0.1:${upstreamPort}`;
      // The lab never rewrites Origin, cookies, or transaction payloads.
      const response = await new Promise((resolve,reject) => {
        upstream = http.request({hostname:'127.0.0.1',port:upstreamPort,path:url.pathname+url.search,method:req.method,headers,signal},resolve);
        upstream.on('error',reject); upstream.setTimeout(15000,()=>upstream.destroy(new Error('Upstream timeout'))); req.pipe(upstream);
      });
      const responseHeaders = cleanHeaders(response.headers);
      responseHeaders['cache-control'] = 'no-store';
      delete responseHeaders.etag; delete responseHeaders['last-modified'];
      res.writeHead(response.statusCode ?? 502,responseHeaders);
      let sent = 0; const started = performance.now();
      for await (const chunk of response) {
        for (let offset=0;offset<chunk.length;offset+=1024) {
          const part = chunk.subarray(offset,offset+1024); sent += part.length;
          if (current.profile.kbps) {
            const wait = sent * 8 / current.profile.kbps - (performance.now()-started);
            if (wait > 0) await sleep(wait,undefined,{signal});
          }
          if (signal.aborted) throw new Error('Disconnected');
          if (!res.write(part)) await once(res,'drain',{signal});
          count('payloadBytes',part.length);
        }
      }
      res.end(); count('completed');
    } catch {
      count('failed');
      upstream?.destroy(); req.resume();
      if (!res.destroyed && !res.headersSent) json(res,502,{detail:'Application endpoint unavailable'});
      else if (!res.destroyed) res.destroy();
    } finally { res.removeListener('close',abort); req.removeListener('aborted',abort); }
  });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  createLab().listen(4174,'127.0.0.1',()=>console.log('WebPulse local lab: http://127.0.0.1:4174 (backend port 8000)'));
}

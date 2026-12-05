import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
const generator = new URL('../scripts/generate-service-worker.mjs',import.meta.url);
async function fixture(run) {
  const dir = await mkdtemp(path.join(tmpdir(),'wp-shell-'));
  try {
    await mkdir(path.join(dir,'assets'));
    for (const file of ['index.html','favicon.svg','assets/app.js','assets/app.css','assets/not-cached.map']) await writeFile(path.join(dir,file),file);
    const generate=async()=>{execFileSync(process.execPath,[fileURLToPath(generator),dir]); return readFile(path.join(dir,'webpulse-sw.js'),'utf8');};
    await run(generate,dir);
  } finally { await rm(dir,{recursive:true,force:true}); }
}
test('shell manifest changes with build content and only includes explicit assets',async()=>fixture(async(generate,dir)=>{
  const first=await generate(); assert.match(first,/assets\/app\.js/); assert.doesNotMatch(first,/not-cached\.map/);
  assert.equal(await generate(),first);
  await writeFile(path.join(dir,'assets/app.js'),'updated'); assert.notEqual(await generate(),first);
}));
test('worker bypasses private APIs and uses offline shell only with intervention enabled',async()=>fixture(async(generate)=>{
  const code=await generate(); const handlers={}; let enabled=true; let offline=true;
  const cache={ match:async key=>key==='/__webpulse_shell_enabled__'?(enabled?new Response('enabled'):undefined):key==='/index.html'?new Response('offline shell'):key==='/assets/app.js'?new Response('cached asset'):undefined };
  vm.runInNewContext(code,{self:{location:{origin:'https://store.test'},addEventListener:(name,fn)=>handlers[name]=fn},URL,Request,Response,caches:{open:async()=>cache},fetch:async()=>{if(offline)throw Error('offline');return new Response('live');}});
  const dispatch=(url,mode='cors',method='GET')=>{let result; handlers.fetch({request:{url:new URL(url,'https://store.test').href,mode,method,headers:new Headers()},respondWith:value=>{result=value;}});return result;};
  for(const url of ['/api/account','/api/cart','/api/orders','/api/products','/api/network/ping','/media/laptop-high.webp','/assets/app.js?other=1','https://elsewhere.test/assets/app.js']) assert.equal(dispatch(url),undefined);
  assert.equal(dispatch('/assets/app.js','cors','POST'),undefined);
  assert.equal(await (await dispatch('/','navigate')).text(),'offline shell');
  assert.equal(await (await dispatch('/assets/app.js')).text(),'cached asset');
  enabled=false; await assert.rejects(dispatch('/','navigate'),/offline/);
  enabled=true; offline=false; assert.equal(await (await dispatch('/','navigate')).text(),'live');
}));

import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scenarios } from './network-profiles.mjs';
import { modes, aggregate, comparison } from './benchmark/metrics.mjs';
import { runBenchmark } from './benchmark/run.mjs';
import { renderReport } from './benchmark/report.mjs';

const args=process.argv.slice(2);
const scenario=args[0]??'recovery';const repeats=Number(args[1]??1);
if(!Object.hasOwn(scenarios,scenario)||!Number.isInteger(repeats)||repeats<1||repeats>10||args.length>2){console.error('Usage: npm run benchmark -w @webpulse/storefront -- <stable|gradual|sudden|unstable|recovery> <1..10 repetitions>');process.exit(1);}
const out=process.env.WEBPULSE_BENCHMARK_OUTPUT ? resolve(process.env.WEBPULSE_BENCHMARK_OUTPUT) : fileURLToPath(new URL('../../benchmark-results/',import.meta.url));await mkdir(out,{recursive:true});
const runs=[];const stamp=new Date().toISOString().replace(/[:.]/g,'-');const prefix=resolve(out,`${scenario}-${stamp}`);
console.log(`Local read-only HTTP benchmark: ${scenario}; ${repeats} repetition(s), five modes. Backend must run at 127.0.0.1:8000. Do not change catalog during runs.`);
console.log('Each run uses a fresh private proxy. Report is not a browser or real-world network benchmark.');
for(let repeat=0;repeat<repeats;repeat++){
  const ordered=modes.map((_,i)=>modes[(i+repeat)%modes.length]);
  for(const mode of ordered){
    console.log(`Run ${repeat+1}/${repeats}: ${mode} (${scenarios[scenario].duration}s)`);
    try {const run=await runBenchmark({mode,scenario});if(runs.length&&runs[0].warmup.referenceHash!==run.warmup.referenceHash)throw new Error('Reference catalog changed between runs; restart with a stable seeded database');runs.push({...run,repeat:repeat+1});await writeFile(prefix+'.partial.json',JSON.stringify({scenario,repeats,runs},null,2));console.log(run.metrics,run.proxy);}
    catch(error){console.error('Benchmark stopped:',error.message,'Completed runs remain in partial JSON (if any).');process.exit(1);}
  }
}
const summary=aggregate(runs);
const predictive=summary.find(r=>r.mode==='predictive');
const comparisons=summary.filter(r=>r.mode!=='predictive').map(r=>({baseline:r.mode,...comparison(r,predictive)}));
const report={schema:2,createdAt:new Date().toISOString(),scenario,repeats,node:process.version,summary,comparisons,runs,
  scope:'Local HTTP workload, real backend and SDK policies, not a full browser test. Encoded response payload bytes include probes, sync and prefetch; exclude headers, upload, shell and untimed setup. Per-response bandwidth cap. Search results compared against initial catalog. Quality differs by mode. No persistent storage or private writes. Schema 2 uses 4 KiB throughput probes (120 s minimum spacing) and a small-catalog cost rule in both active modes. Older reports are not identical policy comparisons. Category bytes include all forwarded upstream bodies, not HTTP headers or proxy-generated errors.'};
await writeFile(prefix+'.json',JSON.stringify(report,null,2));await writeFile(prefix+'.html',renderReport(report));
console.table(summary);console.log(`JSON: ${prefix}.json\nHTML: ${prefix}.html`);

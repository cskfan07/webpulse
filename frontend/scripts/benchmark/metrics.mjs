export const modes = ['native', 'shadow', 'reactive', 'predictive', 'local-baseline'];
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}
export function summarize(tasks) {
  const passed = tasks.filter(t=>t.ok);
  return {attempted:tasks.length, successful:passed.length, failed:tasks.length-passed.length,
    completionPct:tasks.length ? 100*passed.length/tasks.length : null,
    medianSuccessfulMs:percentile(passed.map(t=>t.durationMs),.5), p95SuccessfulMs:percentile(passed.map(t=>t.durationMs),.95),
    medianAllMs:percentile(tasks.map(t=>t.durationMs),.5), lowQualityViews:passed.filter(t=>t.quality==='low').length,
    highQualityViews:passed.filter(t=>t.quality==='high').length, localQueries:passed.filter(t=>t.location==='browser').length};
}
export function summarizeByKind(tasks) {
  return Object.fromEntries(['search','media'].map(kind=>[kind,summarize(tasks.filter(t=>t.kind===kind))]));
}
export function aggregate(runs) {
  return modes.filter(mode=>runs.some(r=>r.mode===mode)).map(mode=>{
    const selected=runs.filter(r=>r.mode===mode); const tasks=selected.flatMap(r=>r.tasks);
    const categories=['ping','bandwidth','catalog','media','other'];
    const meanBodyBytesByCategory=Object.fromEntries(categories.map(key=>[key,selected.every(r=>r.proxy.byCategory?.[key])?selected.reduce((s,r)=>s+r.proxy.byCategory[key].payloadBytes,0)/selected.length:null]));
    return {mode,runs:selected.length,...summarize(tasks),byKind:summarizeByKind(tasks),meanBodyBytesByCategory,meanBodyBytes:selected.reduce((s,r)=>s+r.proxy.payloadBytes,0)/selected.length,
      meanRequests:selected.reduce((s,r)=>s+r.proxy.requests,0)/selected.length,
      meanBlocked:selected.reduce((s,r)=>s+r.proxy.blocked,0)/selected.length};
  });
}
export function comparison(baseline, candidate) {
  const reduction=(a,b)=>a!==null&&b!==null&&a>0 ? (a-b)/a*100 : null;
  return {bodyReductionPct:reduction(baseline.meanBodyBytes,candidate.meanBodyBytes),
    completionChangePoints:baseline.completionPct===null||candidate.completionPct===null?null:candidate.completionPct-baseline.completionPct,
    medianSuccessfulReductionPct:reduction(baseline.medianSuccessfulMs,candidate.medianSuccessfulMs)};
}
// Same foreground arrivals for all modes; enough time remains for the common 8s deadline.
export function workload(duration) {
  const result=[];
  for(let at=3,i=0;at<=duration-9;at+=5,i++) result.push({at,kind:i%2===0?'search':'media',index:Math.floor(i/2)});
  return result;
}

// Lead/recovery are based only on sampled endpoint observations, not hidden profile state.
export function observedTransitions(observations, threshold=600, definition='threshold') {
  let warning=null, incident=null;
  const episodes=[];
  for(const sample of observations){
    const degraded=definition==='engine-state' ? (!sample.reachable||['degrading','offline'].includes(sample.state)) : (!sample.reachable||(sample.responseMs!==null&&sample.responseMs>=threshold));
    if(degraded){
      if(!incident){incident={observedDegradationMs:sample.elapsedMs,warningMs:warning,observedLeadMs:warning===null?null:sample.elapsedMs-warning,observedRecoveryMs:null,observedIncidentDurationMs:null};episodes.push(incident);}
      warning=null;
    }else if(sample.reachable&&sample.responseMs!==null){
      if(incident && (definition!=='engine-state'||sample.state==='healthy')){incident.observedRecoveryMs=sample.elapsedMs;incident.observedIncidentDurationMs=sample.elapsedMs-incident.observedDegradationMs;incident=null;}
      if(!incident&&sample.warning){if(warning===null)warning=sample.elapsedMs;}else warning=null;
    }
  }
  return episodes;
}

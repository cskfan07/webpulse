"""Validate complete case reports and summarize comparable workloads only."""
from collections import Counter
from html import escape
from math import ceil, isfinite
from statistics import mean, median

SCENARIOS = {'stable':35, 'gradual':60, 'sudden':45, 'unstable':55, 'recovery':75}
HTTP_MODES = ('native', 'shadow', 'reactive', 'predictive', 'local-baseline')
VIDEO_MODES = ('standard', 'reactive', 'predictive')
WORKLOADS = ('original', 'expanded', 'video')
COUNTS = ('truePositive','trueNegative','falsePositive','falseNegative','unobserved','pending')


def validate(report, workload, scenario, repeats, product='laptop'):
    if (report['schema'],report['scenario'],report['repeats']) != (2,scenario,repeats):
        raise ValueError('Report schema/scenario/repetitions mismatch')
    video = workload == 'video'
    modes = VIDEO_MODES if video else HTTP_MODES
    runs = report['runs']
    if Counter((r['mode'],r['repeat']) for r in runs) != Counter((m,n) for m in modes for n in range(1,repeats+1)):
        raise ValueError('Missing, duplicated or unexpected mode/repetition')
    reference = None
    for run in runs:
        if run['scenario'] != scenario:
            raise ValueError('Unexpected run scenario')
        if video:
            if report['product'] != product or run['product'] != product:
                raise ValueError('Video product mismatch')
            r = run['result']
            if not isinstance(r['completed'], bool) or not 0 <= r['positionSeconds'] <= 36.1:
                raise ValueError('Invalid playback result')
            if abs(r['highPlayedSeconds']+r['lowPlayedSeconds']-r['positionSeconds']) > .11:
                raise ValueError('Video quality duration mismatch')
            if r['completed'] and (r['positionSeconds'] < 35.9 or r['completionMs'] is None):
                raise ValueError('Invalid completion')
            for k in ('receivedBytes','stallMs','predictiveFragments','failedDownloads'):
                if not isfinite(r[k]) or r[k] < 0:
                    raise ValueError('Invalid video metric')
        else:
            expected = 4 if workload == 'original' else 32
            warmup = run['warmup']
            if warmup['catalogItems'] != expected or not warmup['referenceHash']:
                raise ValueError('Unexpected catalog size or missing reference')
            if reference is not None and reference != warmup['referenceHash']:
                raise ValueError('Catalog reference changed')
            reference = warmup['referenceHash']
            schedule = [(at,'search' if i%2==0 else 'media',i//2) for i,at in enumerate(range(3,SCENARIOS[scenario]-8,5))]
            if run['durationSeconds'] != SCENARIOS[scenario] or [(t['at'],t['kind'],t['index']) for t in run['tasks']] != schedule:
                raise ValueError('HTTP workload schedule mismatch')
            if any(not isinstance(t['ok'],bool) or not isfinite(t['durationMs']) or t['durationMs'] < 0 for t in run['tasks']):
                raise ValueError('Invalid task metric')
            if run['proxy']['payloadBytes'] < 0:
                raise ValueError('Invalid payload count')
    return reference


def percentile(values, p):
    return sorted(values)[max(0,ceil(len(values)*p)-1)] if values else None


def summarize(runs, workload):
    video = workload == 'video'
    rows=[]
    for mode in VIDEO_MODES if video else HTTP_MODES:
        group=[r for r in runs if r['mode']==mode]
        if not group: continue
        row=dict(mode=mode,runs=len(group))
        if video:
            results=[r['result'] for r in group]
            done=[r for r in results if r['completed']]
            started=[r['startupMs'] for r in results if r['startupMs'] is not None]
            row.update(completed=len(done),attempted=len(results),completionPct=100*len(done)/len(results),
                       startupMs=median(started) if started else None,
                       completionMs=median([r['completionMs'] for r in done]) if done else None,
                       started=len(started))
            for key in ('receivedBytes','stallMs','stalls','positionSeconds','highPlayedSeconds','lowPlayedSeconds','predictiveFragments','failedDownloads','peakBufferSeconds','peakWarningBufferSeconds'):
                row[key]=mean(r[key] for r in results)
            row['bodyBytes']=row['receivedBytes']
        else:
            tasks=[t for r in group for t in r['tasks']]
            passed=[t for t in tasks if t['ok']]
            times=[t['durationMs'] for t in passed]
            row.update(completed=len(passed),attempted=len(tasks),completionPct=100*len(passed)/len(tasks),
                       medianMs=percentile(times,.5),p95Ms=percentile(times,.95),
                       bodyBytes=mean(r['proxy']['payloadBytes'] for r in group),
                       requests=mean(r['proxy']['requests'] for r in group),
                       lowViews=sum(t.get('quality')=='low' for t in passed), highViews=sum(t.get('quality')=='high' for t in passed))
            row['byKind']={kind:dict(attempted=sum(t['kind']==kind for t in tasks),completed=sum(t['kind']==kind for t in passed),medianMs=percentile([t['durationMs'] for t in passed if t['kind']==kind],.5),p95Ms=percentile([t['durationMs'] for t in passed if t['kind']==kind],.95)) for kind in ('search','media')}
        rows.append(row)
    return rows


def compare(rows, workload):
    p=next((r for r in rows if r['mode']=='predictive'),None)
    if p is None: return []
    return [dict(baseline=b['mode'],completionPoints=p['completionPct']-b['completionPct'],
                 bodyReductionPct=100*(b['bodyBytes']-p['bodyBytes'])/b['bodyBytes'] if b['bodyBytes'] else None,
                 stallReductionMs=b['stallMs']-p['stallMs'] if workload=='video' else None)
            for b in rows if b['mode']!='predictive']


def forecasts(runs, workload):
    result=[]
    for mode in ('predictive','shadow') if workload!='video' else VIDEO_MODES:
        for horizon in (5,10,15):
            counts=Counter({k:0 for k in COUNTS}); sources=0
            for r in runs:
                if r['mode']!=mode: continue
                evaluations=r['evidence'].get('forecastEvaluation') if workload=='video' else r.get('forecastEvaluation')
                for ev in evaluations or []:
                    if ev['horizonSeconds']==horizon:
                        counts.update({k:ev['counts'][k] for k in COUNTS});sources+=1
            if not sources: continue
            tp,tn,fp,fn=(counts[k] for k in COUNTS[:4]); scored=tp+tn+fp+fn
            result.append(dict(mode=mode,horizon=horizon,sources=sources,**counts,scored=scored,
                               accuracy=100*(tp+tn)/scored if scored else None,
                               recall=100*tp/(tp+fn) if tp+fn else None,
                               precision=100*tp/(tp+fp) if tp+fp else None))
    return result


def render(suite):
    def cell(v): return escape('—' if v is None else f'{v:,.2f}' if isinstance(v,float) else str(v))
    def table(rows, cols):
        return '<div class="scroll"><table><thead><tr>'+''.join('<th>'+cell(label)+'</th>' for _,label in cols)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+cell(r.get(key))+'</td>' for key,_ in cols)+'</tr>' for r in rows)+'</tbody></table></div>'
    common=[('mode','Mode'),('runs','Runs'),('completed','Completed'),('attempted','Attempted'),('completionPct','Completion %'),('bodyBytes','Mean body B')]
    comparison_cols=[('baseline','Baseline'),('completionPoints','Completion change pp'),('bodyReductionPct','Body reduction %')]
    fc=[('mode','Mode'),('horizon','Horizon s')]+[(k,k) for k in COUNTS]+[('scored','Scored'),('accuracy','Accuracy %'),('recall','Recall %'),('precision','Precision %')]
    parts=['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WebPulse validation suite</title><style>body{background:#f7f6f1;color:#203532;font:15px/1.6 system-ui;margin:0}main{max-width:1320px;margin:auto;padding:32px 24px}h1{font-size:40px;letter-spacing:-.04em}h2{margin-top:36px}h3{margin-top:28px}table{background:white;border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:10px;border-bottom:1px solid #dce4de;white-space:nowrap}.scroll{overflow:auto}p{max-width:100ch}.bar{height:14px;background:#176353;border-radius:3px}.plot{display:grid;grid-template-columns:125px 1fr 110px;gap:8px;align-items:center;margin:5px 0}a{color:#176353}</style><main><h1>WebPulse / Validation evidence</h1>', '<p>'+cell(suite['status'])+' · '+cell(len(suite['cases']))+' / '+cell(suite['expectedCases'])+' completed cases · '+cell(suite['repeats'])+' repetition(s) per mode</p>', '<p>HTTP original (4 products) and expanded (32 products) are separate workloads; both use the existing category query and original product image tasks. Video uses isolated Chromium with one selected 36-second clip. No full-storefront throughput or field-network guarantee. Positive reductions are lower costs; negative values are regressions. Quality differs by mode; startup and successful-task latency are conditional. Forecast counts are pooled observed-probe outcomes, not independent trials. Missing/pending outcomes excluded from scored denominators. Mean bytes are per run within each case.</p>']
    for c in suite['cases']:
        video=c['workload']=='video';rows=c['summary'];parts.append('<h2>'+cell(c['workload'])+' / '+cell(c['scenario'])+'</h2>')
        parts.append('<p><a href="'+escape(c['rawHtml'],quote=True)+'">Detailed report</a> · <a href="'+escape(c['rawJson'],quote=True)+'">Raw JSON</a></p>')
        cols=common+([('startupMs','Median startup ms'),('stallMs','Mean stall ms'),('completionMs','Median completion ms'),('highPlayedSeconds','Mean 720p s'),('lowPlayedSeconds','Mean 360p s'),('predictiveFragments','Mean extra fragments'),('peakWarningBufferSeconds','Mean warning peak s')] if video else [('medianMs','Median success ms'),('p95Ms','P95 success ms'),('lowViews','Low views'),('highViews','High views')])
        parts.append(table(rows,cols));parts.append('<h3>Mean response body bytes</h3>')
        maximum=max((r['bodyBytes'] for r in rows),default=0) or 1
        for r in rows: parts.append('<div class="plot"><span>'+cell(r['mode'])+'</span><div><div class="bar" style="width:'+str(100*r['bodyBytes']/maximum)+'%"></div></div><span>'+cell(r['bodyBytes'])+'</span></div>')
        parts.append(table(c['comparisons'],comparison_cols+([('stallReductionMs','Stall reduction ms')] if video else [])))
        if c.get('forecast'):
            parts.append('<details><summary>Forecast evaluation for this scenario</summary>'+table(c['forecast'],fc)+'</details>')
        if not video:
            parts.append(table([dict(mode=r['mode'],kind=k,**v) for r in rows for k,v in r['byKind'].items()],[('mode','Mode'),('kind','Task'),('completed','Completed'),('attempted','Attempted'),('medianMs','Median success ms'),('p95Ms','P95 success ms')]))
    for workload, pooled in suite['pooled'].items():
        parts.append('<h2>'+cell(workload)+' / Completed scenarios pooled</h2><p>Equal repetition count per scenario; HTTP completion weighted by attempted tasks. No cross-workload aggregate. Scenario mix affects means.</p>')
        parts.append(table(pooled['summary'],common+([('stallMs','Mean stall ms'),('highPlayedSeconds','Mean 720p s'),('lowPlayedSeconds','Mean 360p s'),('predictiveFragments','Mean extra fragments')] if workload=='video' else [('medianMs','Pooled median success ms'),('p95Ms','Pooled P95 success ms'),('lowViews','Low views'),('highViews','High views')])));parts.append(table(pooled['forecast'],fc))
    return ''.join(parts)+'</main></html>'

"""Pure report calculations for the isolated browser video benchmark."""
from statistics import median
from html import escape

MODES = ('standard', 'reactive', 'predictive')
# Start the same clip at the same elapsed profile time in each mode.
START_SECONDS = {'stable': 5, 'gradual': 20, 'sudden': 8, 'unstable': 8, 'recovery': 20}
WINDOW_SECONDS = 65


def summarize_run(final):
    m = final['metrics']
    position = final['position']
    fragments = final['fragments']
    appended = sum(f['mediaBytes'] + f['initBytes'] for f in fragments)
    high_seconds = sum(max(0, min(position, f['endSeconds']) - f['startSeconds']) for f in fragments if f['quality'] == 'high')
    low_seconds = sum(max(0, min(position, f['endSeconds']) - f['startSeconds']) for f in fragments if f['quality'] == 'low')
    complete = bool(final['ended'] and position >= m['duration'] - .1 and not final['mediaError'])
    return dict(completed=complete, positionSeconds=position, startupMs=m['startupMs'], stalls=m['stalls'],
                stallMs=m['stallMs'] + final['openStallMs'], receivedBytes=m['bytes'],
                highPlayedSeconds=high_seconds, lowPlayedSeconds=low_seconds,
                switches=m['switches'], predictiveFragments=m['predictiveFragments'], failedDownloads=m['failedDownloads'],
                unplayedAppendedMediaBytes=sum(f['mediaBytes'] for f in fragments if f['startSeconds'] >= position),
                receivedNotAttributedToAppendBytes=max(0, m['bytes'] - appended),
                completionMs=final['endedAt']-final['startedAt'] if complete else None,
                droppedFrames=final['droppedFrames'], totalFrames=final['frames'],
                cancelledDownloads=m.get('cancelledDownloads'), cancelledBytes=m.get('cancelledBytes'), failedBytes=m.get('failedBytes'),
                peakBufferSeconds=m.get('peakBufferSeconds'), peakWarningBufferSeconds=m.get('peakWarningBufferSeconds'), forecastQualityFragments=m.get('forecastQualityFragments'),
                otherUnattributedBytes=max(0,m['bytes']-appended-m['cancelledBytes']-m['failedBytes']) if 'cancelledBytes' in m and 'failedBytes' in m else None)


def aggregate(runs):
    rows = []
    for mode in MODES:
        group = [r['result'] for r in runs if r['mode'] == mode]
        if not group:
            continue
        started = [r['startupMs'] for r in group if r['startupMs'] is not None]
        completed = [r['completionMs'] for r in group if r['completed']]
        row = {'mode': mode, 'runs':len(group), 'completed':len(completed), 'started':len(started),
               'completionPct':100*len(completed)/len(group), 'medianStartupMs':median(started) if started else None,
               'medianCompletionMs':median(completed) if completed else None}
        for key in ('positionSeconds','stalls','stallMs','receivedBytes','highPlayedSeconds','lowPlayedSeconds','switches','predictiveFragments','failedDownloads','unplayedAppendedMediaBytes','receivedNotAttributedToAppendBytes'):
            row['mean'+key[0].upper()+key[1:]] = sum(r[key] for r in group)/len(group)
        for key in ('cancelledDownloads','cancelledBytes','failedBytes','peakBufferSeconds','peakWarningBufferSeconds','forecastQualityFragments','otherUnattributedBytes'):
            values = [r.get(key) for r in group]
            row['mean'+key[0].upper()+key[1:]] = sum(values)/len(values) if all(v is not None for v in values) else None
        rows.append(row)
    return rows


def render_report(report):
    cols = [('mode','Mode'),('runs','Runs'),('completed','Completed'),('started','Started'),('completionPct','Completion %'),('medianStartupMs','Median startup ms'),('meanStallMs','Mean stall ms'),('meanStalls','Mean stalls'),('meanReceivedBytes','Mean video body B'),('meanHighPlayedSeconds','Mean 720p played s'),('meanLowPlayedSeconds','Mean 360p played s'),('meanPositionSeconds','Mean position s'),('meanPredictiveFragments','Mean extra forecast fragments'),('meanSwitches','Mean quality switches'),('meanFailedDownloads','Mean failed downloads'),('meanUnplayedAppendedMediaBytes','Mean wholly unplayed appended B'),('meanReceivedNotAttributedToAppendBytes','Mean body not attributed to append B'),('medianCompletionMs','Median completion ms'),('meanCancelledDownloads','Mean cancelled transfers'),('meanCancelledBytes','Mean cancelled B'),('meanFailedBytes','Mean failed B'),('meanOtherUnattributedBytes','Mean other unattributed B'),('meanPeakBufferSeconds','Mean peak buffer s'),('meanPeakWarningBufferSeconds','Mean warning peak buffer s'),('meanForecastQualityFragments','Mean forecast-selected fragments')]
    def cell(value):
        return escape('—' if value is None else f'{value:.2f}' if isinstance(value,float) else str(value))
    def table(rows, columns):
        return '<div class="scroll"><table><thead><tr>'+''.join('<th>'+escape(label)+'</th>' for _,label in columns)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+cell(row.get(key))+'</td>' for key,_ in columns)+'</tr>' for row in rows)+'</tbody></table></div>'
    out = ['<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WebPulse video benchmark</title><style>body{font:15px/1.55 system-ui;color:#203532;background:#f6f5f0;margin:32px}main{max-width:1300px;margin:auto}h1{font-size:38px;letter-spacing:-.04em}table{border-collapse:collapse;background:white}td,th{padding:10px;border-bottom:1px solid #dce4de;text-align:left;white-space:nowrap}.scroll{overflow:auto}details{padding:12px;border-bottom:1px solid #dce4de}p{max-width:95ch}</style><main><h1>Video performance evidence</h1>', '<p>'+escape(f"{report['scenario']} · {report['product']} · {report['repeats']} repeat(s) per mode")+'</p>', '<p>'+escape(report['scope'])+'</p>', '<h2>Measured results</h2>', table(report['summary'],cols)]
    # Relative differences are directional, not causal estimates; no division by zero.
    by_mode = {r['mode']:r for r in report['summary']}
    p = by_mode.get('predictive')
    comparisons=[]
    if p:
        for name in ('standard','reactive'):
            b=by_mode.get(name)
            if b:
                comparisons.append({'baseline':name,'completionPoints':p['completionPct']-b['completionPct'],'stallReductionMs':b['meanStallMs']-p['meanStallMs'],'payloadReductionPct':100*(1-p['meanReceivedBytes']/b['meanReceivedBytes']) if b['meanReceivedBytes'] else None})
    out.extend(['<h2>Predictive comparison</h2>', '<p>Positive reduction is lower; negative reduction is regression. Read playback duration, completion and quality together. Zero startup/stall differences do not imply an unstarted video was fast.</p>',table(comparisons,[('baseline','Baseline'),('completionPoints','Completion change pp'),('stallReductionMs','Mean stall reduction ms'),('payloadReductionPct','Video body reduction %')])])
    for run in report['runs']:
        f=run['evidence']; r=run['result']
        out.extend(['<details><summary>'+escape(f"{run['mode']} · repeat {run['repeat']} · {'completed' if r['completed'] else 'not completed'}")+'</summary>', '<h3>Run metrics</h3>',table([r],[(key,key) for key in r]), '<h3>Appended fragments</h3>', table(f['fragments'], [('elapsedMs','Elapsed ms'),('index','Fragment'),('quality','Quality'),('startSeconds','Start s'),('endSeconds','End s'),('mediaBytes','Media B'),('initBytes','Init B'),('predictive','Extra forecast')]), '<h3>Observed probes</h3>',table(f['probes'], [('elapsedMs','Elapsed ms'),('responseMs','Response ms'),('reachable','Reachable'),('state','State'),('warning','Warning')]), '<h3>Playback events</h3>',table(f['events'], [('elapsedMs','Elapsed ms'),('event','Event'),('position','Position s')]), '</details>'])
    return ''.join(out)+'</main></html>'

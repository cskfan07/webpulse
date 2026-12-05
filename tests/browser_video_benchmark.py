"""Run real browser video comparisons with an isolated database and local proxy.
Usage from root (backend venv active): python tests/browser_video_benchmark.py recovery 1 laptop
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright
from sqlalchemy import URL
from browser_cleanup import disposable_directory
from browser_storefront_e2e import wait_for_server
from video_benchmark_metrics import MODES, START_SECONDS, WINDOW_SECONDS, aggregate, summarize_run, render_report

ROOT=Path(__file__).resolve().parents[1]
SITE='http://127.0.0.1:4174'
API='http://127.0.0.1:8000'
SCOPE=('Real Chromium playback using the same SDK, player and encoded clip; isolated video-only page, not a full storefront or field test. '
       'Standard uses fixed 720p with monitoring; Reactive masks only forecast video intervention; Predictive uses the full video policy. Schema 2: active modes share measured-delivery quality selection, guarded replacement and recovery hysteresis; all modes retain admitted complete fragments. '
       'Fresh contexts, service workers blocked, browser HTTP cache disabled through routing; same request-admission profile and scheduled playback start. '
       'Proxy has per-response downstream cap, not aggregate WAN shaping; normal uncapped traffic after profile ends. '
       'Fixed 65-second playback observation limit; successful playback may end earlier. Startup and completion medians exclude unstarted and unfinished clips respectively. '
       'Post-start stalls include still-open waits at cutoff; startup separate. Video bytes count received bodies, not HTTP headers or monitoring. '
       '720p/360p seconds inferred from appended fragment intervals and played position (no seeking); not decoded frame quality. '
       'Wholly unplayed appended media bytes exclude partially played fragments and init bytes. Body not attributed to completed appends includes partial/discarded transfers, not exact wasted wire traffic. '
       'Cancelled and failed body counters count bytes actually read before the respective attempt ended; other unattributed includes open or append-failed bodies. Peak buffer is sampled, not a guarantee. Forecast-selected fragments differ from extra lookahead fragments. Proxy counters only cover requests admitted during the profile. No persistent video cache, audio or other shopping traffic. Use at least three repeats; no field generalization.')


def free_ports():
    for port in (8000,4174):
        with socket.socket() as sock:
            try: sock.bind(('127.0.0.1',port))
            except OSError as exc: raise RuntimeError(f'Stop existing server on port {port}.') from exc


def command(page, action, scenario=''):
    return page.evaluate('''async ({action,scenario})=>{const response=await fetch('/__webpulse_lab/'+action+(scenario?'?scenario='+encodeURIComponent(scenario):''),{method:'POST',headers:{'X-WebPulse-Lab':'control'},cache:'no-store',signal:AbortSignal.timeout(4000)});if(!response.ok)throw new Error('Lab control failed '+response.status);return response.json()}''',dict(action=action,scenario=scenario))


def run_case(browser, scenario, mode, product, repeat):
    context=browser.new_context(viewport={'width':1024,'height':768},service_workers='block')
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    context.route('**/*',lambda route:route.continue_() if route.request.url.startswith((SITE+'/', 'blob:'+SITE+'/')) else route.abort())
    try:
        page.goto(SITE+'/',wait_until='load',timeout=15000)
        page.wait_for_function('!!window.__webpulseVideoBenchmark',timeout=10000)
        page.bring_to_front()
        page.evaluate('''()=>{if(document.hidden)throw new Error('Benchmark tab hidden')}''')
        profile=command(page,'start',scenario)
        page.evaluate('''({mode,product})=>window.__webpulseVideoBenchmark.prepare(mode,product)''',dict(mode=mode,product=product))
        page.wait_for_function('''start=>window.__webpulseVideoBenchmark.snapshot().elapsedMs>=start*1000''',arg=START_SECONDS[scenario],timeout=(START_SECONDS[scenario]+5)*1000)
        # No trace values are passed into the player or engine.
        page.evaluate('window.__webpulseVideoBenchmark.start()')
        deadline=time.monotonic()+WINDOW_SECONDS
        samples=[]
        while True:
            current=page.evaluate('window.__webpulseVideoBenchmark.snapshot()')
            samples.append({key:current[key] for key in ('elapsedMs','position','openStallMs','ended','metrics')})
            if errors: raise RuntimeError('Browser script error: '+errors[0])
            if current['ended'] or current['mediaError'] or 'Playback error' in current['metrics']['state'] or time.monotonic()>=deadline: break
            page.wait_for_timeout(500)
        final=page.evaluate('window.__webpulseVideoBenchmark.finish()')
        proxy=command(page,'stop')
        if proxy['id']!=profile['id']: raise RuntimeError('Profile changed during run')
        result=summarize_run(final)
        return dict(mode=mode,scenario=scenario,product=product,repeat=repeat,result=result,evidence=final,samples=samples,proxy=proxy)
    finally:
        context.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scenario',nargs='?',default='recovery',choices=START_SECONDS)
    parser.add_argument('repeats',nargs='?',default=1,type=int,choices=range(1,11))
    parser.add_argument('product',nargs='?',default='laptop',choices=['laptop','headphones','monitor','keyboard'])
    args=parser.parse_args();free_ports()
    vite=ROOT/'node_modules/vite/bin/vite.js'
    if not vite.is_file() or not shutil.which('node') or not shutil.which('npm'): raise RuntimeError('Install locked npm dependencies with npm ci first.')
    npm=['cmd.exe','/d','/c','npm'] if os.name=='nt' else ['npm']
    subprocess.run(npm+['run','build','-w','@webpulse/core'],cwd=ROOT,check=True)
    subprocess.run(['node',str(vite),'build','--config','scripts/video-benchmark.config.mjs'],cwd=ROOT/'frontend',check=True)
    out=Path(os.environ.get('WEBPULSE_BENCHMARK_OUTPUT', ROOT/'benchmark-results')).resolve();out.mkdir(parents=True,exist_ok=True)
    prefix=out/('video-'+args.scenario+'-'+args.product+'-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    report=dict(schema=2,scenario=args.scenario,product=args.product,repeats=args.repeats,scope=SCOPE,runs=[])
    with disposable_directory(prefix='webpulse-video-bench-') as directory:
        temp=Path(directory)
        env={**os.environ,'WEBPULSE_DATABASE_URL':URL.create('sqlite',database=str(temp/'benchmark.sqlite3')).render_as_string(hide_password=False),'WEBPULSE_ALLOWED_ORIGINS':SITE,'WEBPULSE_SECURE_COOKIE':'false'}
        subprocess.run([sys.executable,'-m','alembic','upgrade','head'],cwd=ROOT/'backend',env=env,check=True)
        processes=[]
        with (temp/'servers.log').open('w+',encoding='utf-8') as log:
            try:
                processes.append(subprocess.Popen([sys.executable,'-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000'],cwd=ROOT/'backend',env=env,stdout=log,stderr=log))
                wait_for_server(API+'/health',processes[-1])
                processes.append(subprocess.Popen(['node','scripts/video-benchmark-proxy.mjs'],cwd=ROOT/'frontend',env=env,stdout=log,stderr=log))
                wait_for_server(SITE+'/',processes[-1])
                with sync_playwright() as playwright:
                    browser=playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,headless=True)
                    report['browserVersion']=browser.version
                    try:
                        for repeat in range(args.repeats):
                            for mode in MODES[repeat%3:]+MODES[:repeat%3]:
                                print(f'Run {repeat+1}/{args.repeats}: {mode} · {args.scenario} · {args.product}',flush=True)
                                run=run_case(browser,args.scenario,mode,args.product,repeat+1)
                                report['runs'].append(run)
                                prefix.with_suffix('.partial.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
                                print(json.dumps(run['result']),flush=True)
                    finally: browser.close()
            except Exception:
                log.seek(0);print(log.read()[-10000:],file=sys.stderr);raise
            finally:
                for process in reversed(processes):
                    if process.poll() is None:
                        process.terminate()
                        try: process.wait(timeout=5)
                        except subprocess.TimeoutExpired: process.kill();process.wait()
    report['summary']=aggregate(report['runs'])
    report['createdAt']=datetime.now(timezone.utc).isoformat()
    prefix.with_suffix('.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
    prefix.with_suffix('.html').write_text(render_report(report),encoding='utf-8')
    print(f'JSON: {prefix}.json\nHTML: {prefix}.html\nTemporary database removed.')


if __name__=='__main__': main()

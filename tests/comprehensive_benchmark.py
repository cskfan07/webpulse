"""Run all selected benchmark cases in disposable databases; preserve raw evidence.
From root: python tests/comprehensive_benchmark.py --repeats 1
"""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.request import urlopen

from sqlalchemy import URL
from browser_cleanup import disposable_directory
from browser_video_benchmark import free_ports
from browser_storefront_e2e import wait_for_server
from benchmark_suite_report import SCENARIOS, WORKLOADS, validate, summarize, compare, forecasts, render

ROOT=Path(__file__).resolve().parents[1]
API='http://127.0.0.1:8000'


def write_json(path, data):
    temporary=path.with_suffix(path.suffix+'.tmp')
    temporary.write_text(json.dumps(data,indent=2,allow_nan=False),encoding='utf-8')
    temporary.replace(path)


@contextmanager
def http_backend(workload):
    with disposable_directory(prefix='webpulse-http-suite-') as directory:
        temp=Path(directory)
        env={**os.environ,'WEBPULSE_DATABASE_URL':URL.create('sqlite',database=str(temp/'benchmark.sqlite3')).render_as_string(hide_password=False),'WEBPULSE_ALLOWED_ORIGINS':'http://127.0.0.1:4174','WEBPULSE_SECURE_COOKIE':'false','WEBPULSE_MEDIA_STORAGE':'local'}
        subprocess.run([sys.executable,'-m','alembic','upgrade','head'],cwd=ROOT/'backend',env=env,check=True)
        if workload=='expanded':
            subprocess.run([sys.executable,'-m','app.modules.products.provision_catalog'],cwd=ROOT/'backend',env=env,check=True)
        with (temp/'server.log').open('w+',encoding='utf-8') as log:
            process=subprocess.Popen([sys.executable,'-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000'],cwd=ROOT/'backend',env=env,stdout=log,stderr=log)
            try:
                wait_for_server(API+'/health',process)
                with urlopen(API+'/api/products',timeout=5) as response:
                    if len(json.load(response)) != (4 if workload=='original' else 32):
                        raise RuntimeError('Unexpected seeded catalog size')
                yield
            except BaseException:
                log.seek(0);print(log.read()[-6000:],file=sys.stderr);raise
            finally:
                if process.poll() is None:
                    process.terminate()
                    try: process.wait(timeout=5)
                    except subprocess.TimeoutExpired: process.kill();process.wait()


def load_case(directory):
    finals=[p for p in directory.glob('*.json') if not p.name.endswith('.partial.json')]
    if len(finals)!=1: raise RuntimeError('Expected exactly one final case JSON')
    path=finals[0]; raw=json.loads(path.read_text(encoding='utf-8'))
    partial=json.loads(path.with_suffix('.partial.json').read_text(encoding='utf-8'))
    if raw['runs']!=partial['runs']: raise RuntimeError('Final and partial run evidence differ')
    html=path.with_suffix('.html')
    if not html.is_file(): raise RuntimeError('Missing case HTML')
    return raw,path,html


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--repeats',type=int,choices=range(1,11),default=1)
    parser.add_argument('--scenarios',nargs='+',choices=SCENARIOS,default=list(SCENARIOS))
    parser.add_argument('--workloads',nargs='+',choices=WORKLOADS,default=list(WORKLOADS))
    parser.add_argument('--product',choices=('laptop','headphones','monitor','keyboard'),default='laptop')
    args=parser.parse_args()
    if len(set(args.scenarios))!=len(args.scenarios) or len(set(args.workloads))!=len(args.workloads): parser.error('Select each scenario/workload once')
    free_ports()
    out=ROOT/'benchmark-results'/('validation-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'));out.mkdir(parents=True)
    suite=dict(schema=1,status='running',repeats=args.repeats,scenarios=args.scenarios,workloads=args.workloads,product=args.product,expectedCases=len(args.workloads)*len(args.scenarios),cases=[],pooled={})
    collected={w:[] for w in args.workloads};references={}
    def checkpoint():
        suite['pooled']={w:dict(summary=summarize(r,w),forecast=forecasts(r,w)) for w,r in collected.items() if r}
        write_json(out/'summary.json',suite)
        (out/'index.html').write_text(render(suite),encoding='utf-8')
    def run_case(workload,scenario):
        directory=out/workload/scenario;directory.mkdir(parents=True)
        env={**os.environ,'WEBPULSE_BENCHMARK_OUTPUT':str(directory)}
        print(f'Case {len(suite["cases"])+1}/{suite["expectedCases"]}: {workload} / {scenario}',flush=True)
        if workload=='video':
            command=[sys.executable,'tests/browser_video_benchmark.py',scenario,str(args.repeats),args.product]
        else:
            npm=['cmd.exe','/d','/c','npm'] if os.name=='nt' else ['npm']
            command=npm+['run','benchmark','-w','@webpulse/storefront','--',scenario,str(args.repeats)]
        subprocess.run(command,cwd=ROOT,env=env,check=True)
        raw,path,html=load_case(directory)
        reference=validate(raw,workload,scenario,args.repeats,args.product)
        if reference is not None:
            if workload in references and references[workload]!=reference: raise RuntimeError('Catalog changed between scenarios')
            references[workload]=reference
        rows=summarize(raw['runs'],workload)
        suite['cases'].append(dict(workload=workload,scenario=scenario,referenceHash=reference,scope=raw['scope'],runnerVersion=raw.get('browserVersion',raw.get('node')),rawJson=path.relative_to(out).as_posix(),rawHtml=html.relative_to(out).as_posix(),summary=rows,comparisons=compare(rows,workload),forecast=forecasts(raw['runs'],workload)))
        collected[workload].extend(raw['runs']);checkpoint()
    print(f'Output: {out}',flush=True)
    checkpoint()
    try:
        for workload in args.workloads:
            if workload=='video':
                for scenario in args.scenarios: run_case(workload,scenario)
            else:
                with http_backend(workload):
                    for scenario in args.scenarios: run_case(workload,scenario)
        suite['status']='complete'
    except BaseException as error:
        suite['status']='incomplete';suite['error']=type(error).__name__;raise
    finally:
        checkpoint()
        print(f'Suite status: {suite["status"]}. Report: {out / "index.html"}',flush=True)


if __name__=='__main__': main()

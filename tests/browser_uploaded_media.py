"""Actual Chromium MSE regression for normalized audio/video quality switching.

Run npm test first to compile the real streaming engine, then run this script
with the backend venv, FFmpeg/FFprobe and Playwright Chromium installed.
"""
import functools
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'backend'))
from app.modules.admin.videos import prepare_video
from playwright.sync_api import sync_playwright

HARNESS = '''<!doctype html><video muted playsinline></video><button id="start">Start</button><script type="module">
import {streamVideo} from './engine/streamVideo.js';
import {videoMetrics} from './engine/videoMetrics.js';
const video=document.querySelector('video');
const manifest=await (await fetch('/manifest.json')).json();
window.evidence={appends:[],errors:[]};
video.addEventListener('error',()=>evidence.errors.push(video.error?.message));
let state='high';
const signals=()=>({optimizationEnabled:state!=='off',monitoring:true,latestSample:{reachable:true,browserOnline:true,timestamp:Date.now(),responseMs:40},forecast:{preventiveActionRecommended:state==='low',issuedAt:Date.now()},prediction:{state:'healthy'}});
document.querySelector('#start').onclick=()=>streamVideo(video,manifest,'uploaded-test',location.origin,signals,()=>true,fragment=>{
  evidence.appends.push(fragment);
  if(fragment.index===0)state='low';
  if(fragment.index===1)state='off';
});
window.result=()=>({ended:video.ended,position:video.currentTime,error:video.error?.message||null,stats:videoMetrics.getSnapshot(),...evidence});
</script>'''


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


def main():
    engine=ROOT/'frontend/dist-tests/features/video'
    if not (engine/'streamVideo.js').is_file(): raise RuntimeError('Run npm test first.')
    with tempfile.TemporaryDirectory(prefix='webpulse-upload-browser-') as temp:
        root=Path(temp); source=root/'source.mp4'; token='upload-'+'f'*32
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x240:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-vf',"select='not(mod(n,3))+not(mod(n,7))'",'-fps_mode','vfr','-t','7.4','-c:v','libx264','-threads','2','-c:a','aac',str(source)],check=True)
        manifest=prepare_video(source,root/'media/video'/token,token)
        source.unlink()
        (root/'manifest.json').write_text(json.dumps(manifest),encoding='utf-8')
        (root/'index.html').write_text(HARNESS,encoding='utf-8')
        (root/'engine').mkdir()
        for name in ('streamVideo.js','videoPolicy.js','videoMetrics.js'):
            shutil.copyfile(engine/name,root/'engine'/name)
        server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=str(root)))
        thread=Thread(target=server.serve_forever,daemon=True); thread.start()
        try:
            with sync_playwright() as playwright:
                executable=os.getenv('WEBPULSE_CHROMIUM_EXECUTABLE')
                browser=playwright.chromium.launch(**({'executable_path':executable} if executable else {}))
                try:
                    page=browser.new_page(); errors=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    page.goto(f'http://127.0.0.1:{server.server_port}/')
                    page.wait_for_function('typeof window.result === "function"')
                    assert page.evaluate('(mime)=>MediaSource.isTypeSupported(mime)',manifest['high']['mime']), 'Chromium lacks H264/AAC MSE support'
                    page.click('#start')
                    page.wait_for_function('window.result().ended || window.result().error || window.result().stats.state.startsWith("Playback error")',timeout=30000)
                    result=page.evaluate('window.result()')
                    assert result['ended'] and result['position']>=manifest['duration']-.1 and not result['error'] and not errors, (result,errors)
                    assert [f['quality'] for f in result['appends']]==['high','low','high','high'],result
                    assert result['stats']['switches']==2 and result['stats']['failedDownloads']==0,result
                    print('PASS: actual Chromium H264/AAC playback, two rendition switches, full clip completed')
                finally: browser.close()
        finally:
            server.shutdown(); thread.join(); server.server_close()

if __name__=='__main__': main()

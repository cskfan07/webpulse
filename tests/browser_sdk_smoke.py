"""Optional browser smoke test of the SDK, independent of React/Vite.

Run from repository root after SDK build. Requires Python playwright and
Chromium (install with `python -m playwright install chromium`, or set
CHROMIUM_PATH to an existing Chromium executable). Uses ports 8000 and 5173.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTML = '''<!doctype html><html><body><script type="module">
import { WebPulse } from './sdk/index.js';
window.engine = new WebPulse({probeUrl:'http://127.0.0.1:8000/api/network/ping',intervalMs:200});
window.engine.start();
</script></body></html>'''


def wait_for_server(url):
    for _ in range(50):
        try:
            with urlopen(url, timeout=1):
                return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f'Server unavailable: {url}')


def main():
    with tempfile.TemporaryDirectory() as directory:
        temp = Path(directory)
        shutil.copytree(ROOT / 'packages/webpulse-core/dist', temp / 'sdk')
        (temp / 'index.html').write_text(HTML, encoding='utf-8')
        api = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000'], cwd=ROOT / 'backend', stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        static = subprocess.Popen([sys.executable, '-m', 'http.server', '5173', '--bind', '127.0.0.1'], cwd=temp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            wait_for_server('http://127.0.0.1:8000/health')
            wait_for_server('http://127.0.0.1:5173/')
            with sync_playwright() as playwright:
                path = os.getenv('CHROMIUM_PATH')
                browser = playwright.chromium.launch(executable_path=path or None, headless=True)
                page = browser.new_page()
                page.goto('http://127.0.0.1:5173/')
                page.wait_for_function('window.engine?.getSnapshot().sampleCount >= 3')
                assert page.evaluate('engine.getSnapshot().latestSample.reachable')
                assert page.evaluate('engine.getSnapshot().prediction.state') == 'healthy'
                page.route('**/api/network/ping', lambda route: route.abort())
                page.wait_for_function('engine.getSnapshot().proposedStrategy.imageQuality === "low"')
                assert page.evaluate('engine.getSnapshot().effectiveStrategy.imageQuality') == 'high'
                before = page.evaluate('engine.getSnapshot().sampleCount')
                page.evaluate('engine.setOptimizationEnabled(true)')
                assert page.evaluate('engine.getSnapshot().effectiveStrategy.imageQuality') == 'low'
                page.wait_for_function(f'engine.getSnapshot().sampleCount > {before}')
                page.evaluate('engine.setOptimizationEnabled(false)')
                assert page.evaluate('engine.getSnapshot().effectiveStrategy.imageQuality') == 'high'
                before = page.evaluate('engine.getSnapshot().sampleCount')
                page.wait_for_function(f'engine.getSnapshot().sampleCount > {before}')
                page.unroute('**/api/network/ping')
                page.wait_for_function('engine.getSnapshot().latestSample.reachable')
                browser.close()
            print('PASS: Chromium SDK + real FastAPI probe, failure, toggle continuity, recovery.')
        finally:
            for process in (api, static):
                process.terminate()
                process.wait(timeout=5)


if __name__ == '__main__':
    main()

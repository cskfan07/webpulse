"""Optional real Chromium acceptance suite. Never uses the developer database.
Run from root with backend venv active, npm dependencies and Playwright installed.
"""
import os
import re
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright, expect
from sqlalchemy import URL, create_engine, text
from sqlalchemy.pool import NullPool

from browser_cleanup import disposable_directory

ROOT = Path(__file__).resolve().parents[1]
SITE = 'http://127.0.0.1:4173'
API = 'http://127.0.0.1:8000'
EMAIL = 'browser-check@example.test'
PASSWORD = 'browser-check-only-123'
ACTION = {'Origin': SITE, 'X-WebPulse-Action': 'account'}


def require_free_ports():
    for port in (4173, 8000):
        with socket.socket() as sock:
            try:
                sock.bind(('127.0.0.1', port))
            except OSError as exc:
                raise RuntimeError(f'Stop existing servers on port {port} first.') from exc


def wait_for_server(url, process):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f'Test server exited before readiness: {url}')
        try:
            with urlopen(url, timeout=1) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(.2)
    raise RuntimeError(f'Test server unavailable: {url}')


def sample_count(panel):
    return int(panel.locator('.monitor-sample-count').inner_text().split()[0])


def switch(page):
    return page.locator('header').get_by_role('switch', name='WebPulse optimization')


def navigate(page, hash_value):
    page.evaluate('(hash) => { location.hash = hash }', hash_value)


def private_get(context, path):
    response = context.request.get(SITE + path)
    assert response.ok, f'{path}: {response.status}'
    assert 'no-store' in response.headers.get('cache-control', '')
    return response.json()


def otp_focus_checks(browser):
    """Mock email delivery and Turnstile; exercise the real account UI lifecycle."""
    context = browser.new_context(service_workers='block')
    page = context.new_page()
    challenge_id = 'browser-only-registration-challenge'
    sent = []
    verified = []
    customer = {'id': 123, 'email': EMAIL, 'display_name': 'Browser Check'}
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith((SITE+'/', API+'/')) else route.abort())
    context.add_init_script("""window.turnstile = {
        render: (element, options) => { queueMicrotask(() => options.callback('test-token')); return 'test-widget'; },
        remove: () => {}
    };""")
    def session(route):
        # Hold the response long enough for React to render the checking state.
        time.sleep(.3)
        route.fulfill(status=200 if verified else 401,
                      json=customer if verified else {'detail': 'Sign in required'})
    def register(route):
        sent.append(route.request.post_data_json)
        route.fulfill(status=202, json={'challenge_id': challenge_id, 'purpose': 'register', 'expires_in': 300})
    def verify(route):
        data = route.request.post_data_json
        assert data['challenge_id'] == challenge_id
        if data['code'] != '123456':
            route.fulfill(status=400, json={'detail': 'Invalid code'})
        else:
            verified.append(True)
            route.fulfill(status=200, json=customer)
    context.route(SITE+'/api/account/me', session)
    context.route(SITE+'/api/account/security-config', lambda route: route.fulfill(json={'enabled': True, 'site_key': 'test-key'}))
    context.route(SITE+'/api/account/register', register)
    context.route(SITE+'/api/account/verify', verify)
    try:
        page.goto(SITE+'/#account')
        page.get_by_role('button', name='New here? Create an account').click()
        page.get_by_label('Full name').fill('Browser Check')
        page.get_by_label('Email address').fill(EMAIL)
        page.get_by_label('Password', exact=True).fill(PASSWORD)
        page.get_by_role('button', name='Create account', exact=True).click()
        expect(page.get_by_role('heading', name='Check your email.')).to_be_visible()
        expect(page.get_by_role('heading', name='Your details')).to_have_count(0)
        code = page.get_by_label('Verification code')
        code.fill('111111')
        # Returning from a mail tab triggers the focus-driven session refresh.
        with page.expect_response(lambda r: r.url == SITE+'/api/account/me' and r.status == 401):
            page.evaluate("window.dispatchEvent(new Event('focus'))")
        expect(code).to_be_visible()
        expect(code).to_have_value('111111')
        assert len(sent) == 1 and not verified
        page.get_by_role('button', name='Verify code').click()
        expect(page.get_by_role('alert')).to_have_text('Invalid code')
        code.fill('123456')
        page.get_by_role('button', name='Verify code').click()
        expect(page.get_by_role('heading', name='Your details')).to_be_visible()
        assert verified == [True]
        print('PASS: OTP form and challenge survive guest session revalidation (mocked delivery)', flush=True)
    finally:
        context.close()


def browser_checks(browser, expanded=False):
    catalog_count = 32 if expanded else 4
    context = browser.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
    page = context.new_page()
    page.set_default_timeout(15000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    # Fail closed for requests outside the two local test origins. The generated
    # service worker only caches explicitly listed same-origin shell assets.
    context.route('**/*', lambda route: route.continue_() if route.request.url.startswith((SITE+'/', API+'/')) else route.abort())
    try:
        page.goto(SITE + '/#catalog')
        expect(page.locator('.product-card')).to_have_count(catalog_count)
        expect(switch(page)).to_have_attribute('aria-checked', 'false')
        page.get_by_role('searchbox', name='Search products').fill('PulseBook')
        expect(page.locator('.product-card')).to_have_count(1)
        page.get_by_role('button', name='Clear filters').click()
        expect(page.locator('.product-card')).to_have_count(catalog_count)
        print('PASS: live catalog and search', flush=True)
        if expanded:
            expect(page.locator('.category-card')).to_have_count(8)
            page.locator('.category-card').filter(has_text='Smartphones').click()
            expect(page.locator('.product-card')).to_have_count(4)
            page.get_by_role('button', name='Clear filters').click()
            expect(page.locator('.product-card')).to_have_count(32)
            navigate(page, '#product/orbit-pro')
            expect(page.get_by_role('heading', name='Orbit Pro', exact=True)).to_be_visible()
            expect(page.get_by_text('256 GB', exact=True)).to_be_visible()
            page.get_by_role('button', name='Detail crop').click()
            expect(page.get_by_role('button', name='Detail crop')).to_have_attribute('aria-pressed','true')
            navigate(page, '#catalog')
            expect(page.locator('.product-card')).to_have_count(32)
            print('PASS: expanded categories, product details and gallery', flush=True)


        launcher = page.locator('.engine-drawer-toggle')
        panel = page.locator('#webpulse-monitor-panel')
        launcher.click()
        expect(panel.get_by_role('heading', name='healthy', exact=True)).to_be_visible(timeout=25000)
        before = sample_count(panel)
        expect(panel.get_by_role('button', name='Lab', exact=True)).to_have_count(0)
        panel.get_by_role('button', name='Actions', exact=True).click()
        expect(panel.get_by_role('heading', name='Shadow mode')).to_be_visible()
        panel.get_by_role('switch').click()
        expect(panel.get_by_role('switch')).to_have_attribute('aria-checked', 'true')
        expect(panel.get_by_role('heading', name='Active mode')).to_be_visible()
        panel.get_by_role('button', name='Recovery', exact=True).click()
        expect(panel.get_by_role('heading', name='Cache & recovery')).to_be_visible()
        page.keyboard.press('Escape')
        expect(launcher).to_be_focused()
        expect(panel).to_be_hidden()
        expect(switch(page)).to_have_attribute('aria-checked', 'true')
        with page.expect_response(lambda r: r.url == API+'/api/network/ping' and r.status == 204, timeout=20000):
            pass
        # A response event precedes the React snapshot update.
        page.wait_for_timeout(250)
        launcher.click()
        panel.get_by_role('button', name='Overview', exact=True).click()
        assert sample_count(panel) > before, 'Monitoring stopped while drawer was hidden'
        panel.get_by_role('button', name='Close network monitor').click()
        print('PASS: monitor navigation, shared toggle, Escape and continued sampling', flush=True)

        navigate(page, '#account')
        page.get_by_role('button', name='New here? Create an account').click()
        page.get_by_label('Full name').fill('Browser Check')
        page.get_by_label('Email address').fill(EMAIL)
        page.get_by_label('Password', exact=True).fill(PASSWORD)
        if os.getenv('WEBPULSE_TEST_BAG_READINESS') == '1':
            with page.expect_response(lambda r: r.url.startswith(SITE+'/api/cart?customer_id=') and r.request.method == 'GET' and r.ok, timeout=20000):
                page.get_by_role('button', name='Create account', exact=True).click()
        else:
            page.get_by_role('button', name='Create account', exact=True).click()
        expect(page.get_by_role('heading', name='Your details')).to_be_visible()
        for label, value in [('Recipient','Browser Check'),('Street address','Test street'),('City','Pune'),('Postal code','411001')]:
            page.get_by_label(label, exact=True).fill(value)
        page.get_by_role('button', name='Save address').click()
        expect(page.locator('.address-row')).to_have_count(1)
        profile = private_get(context, '/api/account/me')
        assert profile['email'] == EMAIL and 'password_hash' not in profile
        cookie = next(c for c in context.cookies() if c['name'] == 'webpulse_session')
        assert cookie['httpOnly'] and cookie['sameSite'] == 'Strict' and cookie['path'] == '/api'
        assert 'webpulse_session' not in page.evaluate('document.cookie')
        print('PASS: registration, private session and saved address', flush=True)

        if os.getenv('WEBPULSE_TEST_ACCOUNT_CONTINUITY') == '1':
            # Both switch states retain identity, only active mode admits offline edits.
            switch(page).click()
            expect(switch(page)).to_have_attribute('aria-checked', 'false')
            account_writes = []
            def track_account_write(request):
                if request.url.split('?')[0] in (SITE+'/api/account/actions', API+'/api/account/actions') and request.method == 'POST':
                    account_writes.append(request.url)
            page.on('request', track_account_write)
            context.set_offline(True)
            try:
                expect(page.get_by_text('Previously verified account', exact=False)).to_be_visible(timeout=25000)
                assert page.evaluate('navigator.onLine') is False
                expect(page.locator('header').get_by_role('link', name='My account')).to_be_visible()
                expect(page.get_by_role('button', name='Save address')).to_be_disabled()
                switch(page).click()
                expect(page.get_by_role('button', name='Save address')).to_be_enabled()
                for label, value in [('Recipient','Offline Check'),('Street address','Second street'),('City','Pune'),('Postal code','411002')]:
                    page.get_by_label(label, exact=True).fill(value)
                page.get_by_role('button', name='Save address').click()
                address_status = page.locator('.account-section').filter(has=page.get_by_role('heading', name='Saved addresses', exact=True)).locator('.account-action-status')
                expect(address_status.get_by_role('status')).to_have_text('Data will sync when online')
                expect(page.locator('.address-row')).to_have_count(2)
                expect(page.get_by_text('Local draft', exact=True)).to_be_visible()
                page.get_by_label('Name', exact=True).fill('Offline Profile')
                page.get_by_role('button', name='Save changes').click()
                profile_status = page.locator('.account-section').filter(has=page.get_by_role('heading', name='Profile', exact=True)).locator('.account-action-status')
                expect(profile_status.get_by_role('status')).to_have_text('Data will sync when online')
                expect(address_status.get_by_role('status')).to_have_text('Data will sync when online')
                assert not account_writes, f'Offline edits dispatched account writes: {account_writes}'
                navigate(page, '#catalog')
            finally:
                page.remove_listener('request', track_account_write)
                context.set_offline(False)
            navigate(page, '#account')
            expect(page.get_by_text('Profile saved.', exact=True)).to_be_visible(timeout=45000)
            expect(page.get_by_text('Local draft', exact=True)).to_have_count(0, timeout=45000)
            assert private_get(context, '/api/account/me')['display_name'] == 'Offline Profile'
            addresses = private_get(context, '/api/account/addresses')
            assert len(addresses) == 2
            # Restore the baseline for the existing checkout assertions.
            page.locator('.address-row').filter(has_text='Offline Check').get_by_role('button', name='Remove').click()
            expect(page.locator('.address-row')).to_have_count(1)
            expect(page.locator('.account-action-status')).to_have_count(0, timeout=25000)
            assert len(private_get(context, '/api/account/addresses')) == 1
            print('PASS: identity in both modes, offline profile/address replay and cleanup', flush=True)

        if os.getenv('WEBPULSE_TEST_DETAIL_STABILITY') == '1':
            # Fail only the engine probe. The public product and private API are
            # still available, allowing deterministic account loss/revalidation.
            switch(page).click()
            expect(switch(page)).to_have_attribute('aria-checked', 'false')
            detail_requests = []
            def track_detail(request):
                if request.url.split('?')[0] == API+'/api/products/laptop':
                    detail_requests.append(request.url)
            page.on('request', track_detail)
            navigate(page, '#product/laptop')
            heading = page.get_by_role('heading', name='PulseBook Pro', exact=True)
            expect(heading).to_be_visible()
            assert len(detail_requests) == 1, detail_requests
            for _ in range(2):
                page.route(API+'/api/network/ping', lambda route: route.abort('failed'))
                try:
                    # Account identity stays visible in shadow mode after failed probe.
                    expect(page.locator('.engine-drawer-toggle')).to_contain_text('Unreachable', timeout=30000)
                    expect(page.locator('header').get_by_role('link', name='My account')).to_be_visible()
                    expect(heading).to_be_visible()
                finally:
                    page.unroute(API+'/api/network/ping')
                expect(page.locator('header').get_by_role('link', name='My account')).to_be_visible(timeout=30000)
                expect(heading).to_be_visible()
                assert len(detail_requests) == 1, detail_requests
            # Route entry while the endpoint rejects product data settles on one
            # error instead of retrying on subsequent probes. Retry is explicit.
            page.route(API+'/api/products/headphones', lambda route: route.abort('failed'))
            navigate(page, '#product/headphones')
            expect(page.get_by_role('heading', name='Product unavailable')).to_be_visible()
            page.wait_for_timeout(6000)
            expect(page.get_by_role('heading', name='Product unavailable')).to_be_visible()
            page.unroute(API+'/api/products/headphones')
            page.get_by_role('button', name='Try again', exact=True).click()
            expect(page.get_by_role('heading', name='Sonic Wireless', exact=True)).to_be_visible()
            page.remove_listener('request', track_detail)
            switch(page).click()
            expect(switch(page)).to_have_attribute('aria-checked', 'true')
            print('PASS: public detail survives OFF-mode account transitions and failure settles until retry', flush=True)

        navigate(page, '#product/laptop')
        expect(page.get_by_role('heading', name='PulseBook Pro', exact=True)).to_be_visible()
        if os.getenv('WEBPULSE_TEST_BAG_READINESS') == '1':
            # No bag route has been visited: automatic authenticated priming is required.
            add_button = page.get_by_role('button', name='Add to bag', exact=True)
            expect(add_button).to_be_enabled(timeout=20000)
            initial_bag = private_get(context, '/api/cart')
            assert initial_bag['items'] == []
            switch(page).click()
            expect(switch(page)).to_have_attribute('aria-checked', 'false')
            cart_writes = []
            def track_cart_write(request):
                if '/api/cart/' in request.url and request.method in ('PUT', 'POST'):
                    cart_writes.append(request.url)
            page.on('request', track_cart_write)
            context.set_offline(True)
            try:
                expect(add_button).to_be_disabled()
                expect(page.get_by_text('Reconnect to add to your bag.', exact=True)).to_be_visible()
                switch(page).click()
                expect(switch(page)).to_have_attribute('aria-checked', 'true')
                expect(add_button).to_be_enabled(timeout=20000)
                add_button.click()
                expect(page.locator('.purchase-actions').get_by_text('Data will sync when online', exact=True)).to_be_visible()
                icon = page.locator('.purchase-actions .saved-sync-icon').first
                expect(icon).to_be_visible()
                bounds = icon.bounding_box()
                assert bounds and 0 < bounds['width'] <= 24 and 0 < bounds['height'] <= 24, bounds
                assert not cart_writes, cart_writes
            finally:
                page.remove_listener('request', track_cart_write)
                context.set_offline(False)
            navigate(page, '#cart')
            toast = page.get_by_test_id('bag-sync-toast')
            expect(toast.get_by_role('status')).to_have_text('Bag synchronized.', timeout=45000)
            expect(page.get_by_role('region', name='Bag recovery')).to_have_count(0)
            expect(toast).to_have_count(0, timeout=8000)
            navigate(page, '#product/laptop')
            navigate(page, '#cart')
            expect(toast).to_have_count(0)
            assert private_get(context, '/api/cart')['items'][0]['quantity'] == 1
            page.locator('.bag-line').get_by_role('button', name='Remove', exact=True).click()
            expect(page.get_by_role('heading', name='Your bag is empty.')).to_be_visible()
            assert private_get(context, '/api/cart')['items'] == []
            navigate(page, '#product/laptop')
            expect(page.get_by_role('heading', name='PulseBook Pro', exact=True)).to_be_visible()
            print('PASS: login primes bag, OFF explains offline block, ON queues without prior bag visit and replays', flush=True)
        views = page.locator('.gallery-tabs button')
        assert views.count() >= 2
        views.nth(1).click()
        expect(views.nth(1)).to_have_attribute('aria-pressed', 'true')
        # Reduced-motion test context keeps clips manual.
        gallery = page.get_by_role('region', name='Product media gallery')
        expect(gallery.get_by_role('button', name='Previous media')).to_be_enabled()
        gallery.get_by_role('button', name='Clip 1', exact=True).click()
        expect(gallery.get_by_role('button', name='Watch video')).to_be_visible()
        expect(gallery.locator('video')).to_have_count(0)
        expect(gallery.get_by_role('button', name='Next media')).to_be_disabled()
        gallery.get_by_role('button', name='Previous media').click()
        expect(gallery.locator('.detail-image img')).to_have_count(1)
        gallery.get_by_role('button', name='Next media').click()
        expect(gallery.get_by_role('button', name='Clip 1', exact=True)).to_have_attribute('aria-pressed', 'true')
        if os.getenv('WEBPULSE_TEST_VIDEO') == '1':
            assert page.evaluate("typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('video/mp4; codecs=\"avc1.42c01f\"')"), 'Chromium lacks the demo H.264 MSE codec'
            page.get_by_role('button', name='Watch video').click()
            page.wait_for_function("document.querySelector('.product-video video')?.currentTime > 1", timeout=20000)
            before_video = page.locator('.product-video video').evaluate('(v) => v.currentTime')
            context.set_offline(True)
            try:
                page.wait_for_function("start => document.querySelector('.product-video video').currentTime > start + .5", arg=before_video, timeout=5000)
            finally:
                context.set_offline(False)
            page.wait_for_function("start => document.querySelector('.product-video video').currentTime > start + 5", arg=before_video, timeout=35000)
            page.get_by_role('button', name='Close video').click()
            expect(page.locator('.product-video video')).to_have_count(0)
            gallery.get_by_role('button', name='Watch video').click()
            expect(gallery.locator('video')).to_have_count(1)
            gallery.get_by_role('button', name='Previous media').click()
            expect(gallery.locator('video')).to_have_count(0)
            expect(gallery.locator('.detail-image img')).to_have_count(1)
            print('PASS: actual segmented video playback, buffered offline continuation, reconnection and gallery teardown', flush=True)
        page.get_by_role('button', name='Add to bag', exact=True).click()
        expect(page.get_by_text('Added to your bag.', exact=False)).to_be_visible()
        navigate(page, '#cart')
        increment = page.get_by_role('button', name='Increase PulseBook Pro quantity')
        expect(increment).to_be_enabled()
        initial = private_get(context, '/api/cart')
        assert initial['items'][0]['quantity'] == 1
        # A physical browser-offline test, not just injected engine values.
        context.set_offline(True)
        expect(page.get_by_role('heading', name='Checkout paused')).to_be_visible()
        increment.click()
        expect(page.get_by_role('heading', name='Changes awaiting sync')).to_be_visible()
        expect(page.get_by_text('laptop: quantity 2')).to_be_visible()
        assert page.evaluate('navigator.onLine') is False
        expect(page.get_by_role('button', name='Place COD order')).to_have_count(0)
        # OFF pauses replay; reconnect without allowing the pending intent to run.
        switch(page).click()
        expect(switch(page)).to_have_attribute('aria-checked', 'false')
        context.set_offline(False)
        assert private_get(context, '/api/cart') == initial
        expect(page.get_by_text('Optimization is off.', exact=False)).to_be_visible()
        switch(page).click()
        toast = page.get_by_test_id('bag-sync-toast')
        expect(toast.get_by_role('status')).to_have_text('Bag synchronized.', timeout=45000)
        expect(page.get_by_role('region', name='Bag recovery')).to_have_count(0)
        expect(toast).to_have_count(0, timeout=8000)
        recovered = private_get(context, '/api/cart')
        assert recovered['version'] == initial['version'] + 1 and recovered['items'][0]['quantity'] == 2
        assert private_get(context, '/api/orders') == []
        print('PASS: offline intent, paused checkout, OFF gate and automatic recovery', flush=True)

        # Reject a forged origin, without modifying the verified cart.
        denied = context.request.put(SITE+'/api/cart/items', headers={**ACTION, 'Origin':'https://untrusted.example'}, data={'product_id':'laptop','quantity':3,'version':recovered['version']})
        assert denied.status == 403 and private_get(context, '/api/cart') == recovered
        expect(page.get_by_role('button', name='Place COD order')).to_be_enabled(timeout=25000)
        with page.expect_response(lambda r: r.url.split('?')[0] == SITE+'/api/orders' and r.request.method == 'POST') as result:
            page.get_by_role('button', name='Place COD order').click()
        assert result.value.ok
        order = result.value.json()
        assert order["payment_method"] == "cod" and order["payment_status"] == "pending"
        expect(page.get_by_role('heading', name='Thank you for your order.')).to_be_visible()
        replay = context.request.post(SITE+'/api/orders', headers=ACTION, data=result.value.request.post_data_json)
        assert replay.ok and replay.json() == order
        assert private_get(context, '/api/cart')['items'] == []
        assert private_get(context, '/api/orders') == [order]
        navigate(page, '#orders')
        expect(page.get_by_role('heading', name=f"Order #{order['id']}")).to_be_visible()
        print('PASS: checkout, idempotent replay, cleared bag and order history', flush=True)

        if os.getenv('WEBPULSE_TEST_SAVED') == '1':
            # Private snapshots stay in this tab; only explicitly requested save
            # edits survive tab closure. No private response bodies enter IDB.
            navigate(page, '#account')
            expect(page.locator('.address-row')).to_have_count(1)
            navigate(page, '#product/laptop')
            expect(page.get_by_role('button', name='Save product', exact=True)).to_be_enabled(timeout=25000)
            assert private_get(context, '/api/account/saved-products')['product_ids'] == []
            context.set_offline(True)
            try:
                page.get_by_role('button', name='Save product', exact=True).click()
                expect(page.get_by_text('Saved on this device', exact=False)).to_be_visible()
                navigate(page, '#account')
                expect(page.get_by_text('Previously verified account', exact=False)).to_be_visible()
                expect(page.locator('.address-row')).to_have_count(1)
                expect(page.get_by_role('button', name='Save address')).to_be_enabled()
                navigate(page, '#orders')
                expect(page.get_by_role('heading', name=f"Order #{order['id']}")).to_be_visible()
                navigate(page, '#saved')
                expect(page.get_by_role('heading', name='Awaiting synchronization')).to_be_visible()
                record = page.evaluate('''async () => {
                  const db = await new Promise((resolve,reject) => {const r=indexedDB.open('webpulse-saved-intents-v1',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
                  try {return await new Promise((resolve,reject)=>{const r=db.transaction('saved-intents').objectStore('saved-intents').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});} finally {db.close();}
                }''')
                assert len(record) == 1 and record[0]['edits'] == [{'product_id':'laptop','saved':True}]
                assert set(record[0]) == {'customer_id','operation_id','revision','version','createdAt','phase','edits'}
                page.close()
            finally:
                context.set_offline(False)
            # With no storefront tab open, the server has not been changed.
            assert private_get(context, '/api/account/saved-products')['product_ids'] == []
            page = context.new_page(); page.set_default_timeout(15000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.goto(SITE + '/#saved')
            expect(page.get_by_text('Saved products synchronized.', exact=True)).to_be_visible(timeout=45000)
            assert private_get(context, '/api/account/saved-products')['product_ids'] == ['laptop']
            expect(page.get_by_role('link', name='PulseBook Pro', exact=True)).to_be_visible()
            launcher = page.locator('.engine-drawer-toggle')
            panel = page.locator('#webpulse-monitor-panel')
            print('PASS: offline private-page continuity, durable saved product, tab closure and verified replay', flush=True)

        navigate(page, '#account')
        page.get_by_role('button', name='Sign out').click()
        expect(page.get_by_role('heading', name='Welcome back.')).to_be_visible()
        assert context.request.get(SITE+'/api/orders').status == 401
        # Check that neither account data nor private routes entered public storage.
        keys = page.evaluate('''async () => {
          const db = await new Promise((resolve,reject) => {const r=indexedDB.open('webpulse-public-v1',1); r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
          try {return await new Promise((resolve,reject)=>{const r=db.transaction('resources').objectStore('resources').getAllKeys();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});} finally {db.close();}
        }''')
        assert keys and all(re.fullmatch(re.escape(API) + r'/(?:api/products(?:/[a-zA-Z0-9_-]+)?|media/[a-zA-Z0-9_-]+-(?:high|low)\.webp)', k) for k in keys)
        cache_urls = page.evaluate('''async () => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r=>r.url)))).flat()''')
        assert all('/api/' not in url for url in cache_urls)
        navigate(page, '#catalog')
        expect(page.locator('.product-card')).to_have_count(catalog_count)
        # Reload online once with optimization active to guarantee a fresh
        # catalog request, rather than assuming the earlier OFF load was cached.
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('.product-card')).to_have_count(catalog_count)
        page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=30000)
        page.wait_for_function('''async (key) => {
          const db = await new Promise((resolve,reject) => {const r=indexedDB.open('webpulse-public-v1',1); r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
          try { return await new Promise((resolve,reject)=>{const r=db.transaction('resources').objectStore('resources').get(key);r.onsuccess=()=>resolve(Boolean(r.result && Date.now()-r.result.savedAt < 300000));r.onerror=()=>reject(r.error);}); } finally {db.close();}
        }''', arg=API+'/api/products', timeout=15000)
        context.set_offline(True)
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('.product-card')).to_have_count(catalog_count, timeout=25000)
        expect(page.get_by_text('Offline copy from persistent storage.', exact=False)).to_be_visible()
        context.set_offline(False)
        expect(switch(page)).to_have_attribute('aria-checked', 'true')
        page.set_viewport_size({'width':390,'height':844})
        page.wait_for_function('document.documentElement.scrollWidth <= innerWidth + 1')
        launcher.click()
        expect(panel).to_be_visible()
        page.keyboard.press('Escape')
        expect(panel).to_be_hidden()
        assert not errors, f'Uncaught browser errors: {errors}'
        print('PASS: logout, public-only storage, offline shell reload and mobile layout', flush=True)
        return order
    finally:
        context.close()


def main():
    require_free_ports()
    if not shutil.which('node') or not shutil.which('npm'):
        raise RuntimeError('Node and npm are required.')
    vite = ROOT/'node_modules/vite/bin/vite.js'
    if not vite.is_file():
        raise RuntimeError('Install locked dependencies with npm ci before running browser tests.')
    env = {**os.environ, 'VITE_API_URL':API, 'VITE_NETWORK_LAB':'0', 'VITE_SAME_ORIGIN':'0'}
    build = ['cmd.exe','/d','/c','npm','run','build'] if os.name == 'nt' else ['npm','run','build']
    subprocess.run(build, cwd=ROOT, env=env, check=True)
    with disposable_directory(prefix='webpulse-e2e-') as directory:
        temp = Path(directory)
        env.update(WEBPULSE_DATABASE_URL=URL.create('sqlite', database=str(temp/'acceptance.sqlite3')).render_as_string(hide_password=False), WEBPULSE_ALLOWED_ORIGINS=SITE, WEBPULSE_SECURE_COOKIE='false', WEBPULSE_MEDIA_STORAGE='local', WEBPULSE_AUTH_HARDENING='0', WEBPULSE_SERVE_STOREFRONT='0')
        subprocess.run([sys.executable,'-m','alembic','upgrade','head'], cwd=ROOT/'backend', env=env, check=True)
        expanded = os.getenv('WEBPULSE_TEST_EXPANDED') == '1'
        if expanded:
            subprocess.run([sys.executable,'-m','app.modules.products.provision_catalog'], cwd=ROOT/'backend', env=env, check=True)
        processes = []
        with (temp/'servers.log').open('w+', encoding='utf-8') as log:
            try:
                processes.append(subprocess.Popen([sys.executable,'-m','uvicorn','app.main:app','--host','127.0.0.1','--port','8000'], cwd=ROOT/'backend', env=env, stdout=log, stderr=log))
                wait_for_server(API+'/health', processes[-1])
                processes.append(subprocess.Popen(['node',str(vite),'preview','--host','127.0.0.1','--port','4173','--strictPort'], cwd=ROOT/'frontend', env=env, stdout=log, stderr=log))
                wait_for_server(SITE+'/', processes[-1])
                db = create_engine(env['WEBPULSE_DATABASE_URL'], poolclass=NullPool)
                try:
                    with db.connect() as connection:
                        initial_stock = connection.execute(text("SELECT stock FROM inventory WHERE product_id='laptop'")).scalar_one()
                finally:
                    db.dispose()
                with sync_playwright() as playwright:
                    browser = playwright.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None, headless=True)
                    try:
                        otp_focus_checks(browser)
                        order = browser_checks(browser, expanded=expanded)
                    finally:
                        browser.close()
                db = create_engine(env['WEBPULSE_DATABASE_URL'], poolclass=NullPool)
                try:
                    with db.connect() as connection:
                        final_stock = connection.execute(text("SELECT stock FROM inventory WHERE product_id='laptop'")).scalar_one()
                        assert final_stock == initial_stock - order['items'][0]['quantity']
                        assert connection.execute(text('SELECT count(*) FROM orders')).scalar_one() == 1
                finally:
                    db.dispose()
                print('PASS: database stock and order count after idempotent checkout')
            except Exception:
                log.seek(0)
                print(log.read()[-12000:], file=sys.stderr)
                raise
            finally:
                for process in reversed(processes):
                    if process.poll() is None:
                        process.terminate()
                        try:
                            process.wait(timeout=5)
                        except subprocess.TimeoutExpired:
                            process.kill(); process.wait()
    print('PASS: all storefront browser acceptance checks (temporary database removed).')


if __name__ == '__main__':
    main()

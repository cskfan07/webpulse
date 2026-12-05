# Test guide

## Automated

SDK and storefront catalog: `npm test` (or use global `tsc -p packages/webpulse-core/tsconfig.json` and `node --test packages/webpulse-core/tests/*.test.mjs`). Backend: `cd backend && python -m pytest -q`.

Database tests use isolated, migrated temporary SQLite files, even if PostgreSQL is configured in the developer shell. Test coverage includes catalog persistence, migrations, constraints, unchanged response contracts and readiness failure. PostgreSQL migration SQL can be generated without a running server:

```bash
# Git Bash, from backend directory
WEBPULSE_DATABASE_URL='postgresql+psycopg://user:password@localhost/webpulse' python -m alembic upgrade head --sql
```

This checks SQL generation only; verify actual PostgreSQL migrations, connection, catalog and constraints separately on a disposable PostgreSQL database. Do not downgrade a production database. Run `python -m alembic check` against a migrated development database to detect schema drift.

## Manual storefront acceptance

1. Start both servers using README. Open storefront and verify four products.
2. Check that monitoring starts with optimization OFF; wait for the window sample count to increase.
3. In DevTools request blocking, block `*/api/network/ping` only, keeping catalog and images available. Wait for the next probe. Proposed low quality, effective high quality should be visible.
4. Toggle ON. Effective quality becomes low without resetting history. Inspect image request URLs in Network tab.
5. Toggle OFF. Effective quality becomes high; subsequent probes continue. Unblock ping. Wait for recovery samples; the bounded heuristic may need several samples to return to healthy.
6. Search for `laptop` in the header, submit and clear the search. Verify catalog still functions in both switch states.
7. Select Audio; only audio products should appear. Select the same category again or clear filters to restore all products. Sort price ascending/descending and by name; verify order and count. Search for a nonexistent product and clear filters from the empty state.
8. Test viewport widths of 320, 390, 768 and 1280 px. Verify navigation, switch, search and catalog remain visible without horizontal overflow. Use Tab and Enter/Space to test keyboard access.
9. Stop backend and reload: catalog error and Retry should appear. Restart backend and retry. Check console for unexpected errors.
10. Run `npm run build` from repository root; verify production compilation and note bundle sizes separately from measured page load time.

These are functional checks, not controlled benchmarks. Browser caching can change transferred bytes. A genuine comparison must control cache state and network traces.

## Product catalog and adaptive media acceptance

- From the root run `npm test` (6 SDK + 9 catalog/route/media unit tests), then `npm run build` and `npm audit`.
- From backend run `python -m pytest -q` (19 tests). No new migration is needed.
- Open the storefront with both servers running. Combine category, search, price and availability filters; clear filters and check that all results return.
- Open a product from its name or picture. Verify the breadcrumb, price, availability, known specifications, overview and detail crop. Refresh a direct URL such as `/#product/laptop`; use browser Back to restore the catalog and its filters. Test an unknown ID and the retry state.
- In DevTools Network, with cache disabled, compare the selected gallery asset under a healthy connection and throttled conditions. In Shadow Mode the standard image remains selected; in Active Mode, a low-quality asset should be requested when the effective strategy becomes low. Confirm probe history continues in both modes and when navigating between catalog and details. Compare file sizes shown by the Media information disclosure with actual response sizes; cache and HTTP overhead mean transfer sizes can differ. Do not treat a file-size comparison as an end-to-end performance benchmark.
- Check at desktop and 375px widths, keyboard navigation, browser console, and that switching the gallery does not fetch unselected gallery views. Return to the collection using header navigation and search.
- Gallery detail crops are derived from original demo illustrations; no real photos, checkout or ratings have been added. To regenerate the checked-in media and manifest, install Pillow in a tooling environment and run `python scripts/build_catalog_media.py` at the repository root; it is not needed to run the API.

## Customer accounts
- Run `python -m alembic upgrade head` and `python -m alembic check` before starting the API.
- Open the storefront at `http://localhost:5173/#account`, register using test data and a password of at least 12 characters, refresh, edit the profile, add and remove a saved address, sign out and sign back in.
- Verify that account API responses have `Cache-Control: no-store`, and the session cookie is HttpOnly and SameSite=Strict. Never use real personal data in benchmark runs.
- Verify a second customer cannot see/delete the first customer's address; invalid credentials and expired sessions return 401; untrusted mutation origins return 403.
- The development proxy keeps `/api/account` same-origin. In production route `/api/account/*` to FastAPI under the storefront HTTPS origin, configure `WEBPULSE_ALLOWED_ORIGINS` and `WEBPULSE_SECURE_COOKIE=true`, and use shared rate limiting. For Vite preview, explicitly allow its origin if different from port 5173. Do not expose the dev server publicly.
- Future Service Worker and synchronization implementations must exclude account requests/responses, passwords, cookies and private addresses from persistent caches, telemetry and offline queues.

## Floating network monitor
- Open the monitor from the lower-right launcher or any existing network information link. Check that the original in-page monitor is no longer present and the links do not scroll or change the active product/account route.
- Scroll the storefront while expanded. The panel stays fixed; only its content scrolls when vertical space is limited. Collapse using the launcher; re-open after several probes and verify the sample window/current endpoint response continues updating. The window is bounded, so its count eventually stops growing.
- Toggle optimization in the drawer and verify the header switch reflects the same state. Collapse/reopen without changing optimization and confirm the current policy is unchanged.
- Test at 320, 390, 768 and 1280px widths and in a short landscape viewport. Verify the collapsed launcher is compact, the panel is scrollable and there is no horizontal page overflow. The panel is non-modal; close it when it overlaps shopping controls.
- Use Tab, Enter/Space and Escape while focused inside the drawer. Escape closes the panel and returns focus to the launcher. Hidden content must not receive keyboard focus. Verify the launcher reports expanded/collapsed state.
- Check direct product and account URLs and navigation between them. The drawer stays mounted and continues to receive current engine snapshots. No additional polling loop or engine instance is created by the drawer.

### Shopping acceptance

- Sign in using a demo customer and save a dummy address. Browse a product, add it to the bag, adjust quantity and remove an item.
- Place a demo order with an address. Confirm the bag clears, order history shows the order and stock decreases once.
- Backend regression tests cover stale cart versions, price/stock changes, request replay, address ownership, trusted-origin enforcement, quantity limits and concurrent checkout of the last unit.
- Verify mobile layout, floating monitor open/close and optimization switch on cart and order routes. Offline cart edits, persisted checkout retry after reload and synchronization are not implemented yet.

## Continuous network intelligence

- Start backend and storefront; open the floating monitor. Wait for at least three endpoint samples. Healthy, visible sessions target a five-second delay after each completed probe; warm-up or unstable reachable sessions target two seconds, endpoint failure/offline five seconds and hidden tabs fifteen seconds. Browser scheduling and request duration can lengthen actual intervals. A fixed `intervalMs` remains available for tests.
- The optional bandwidth endpoint returns exactly 4 KiB of non-sensitive, incompressible bytes with `no-store, no-transform`. One attempt per 120 seconds at most, after three stable reachable samples, only in visible/online sessions and only without fresh throughput observations. No bandwidth requests are made in the browser-offline state. If a request is interrupted or timing unavailable, throughput remains unknown.
- Open DevTools Network. Disable cache for controlled experiments. Browse product details/media, throttle connectivity, switch between profiles and confirm signal updates. Passive throughput excludes cached or timing-restricted resources, short transfers, exposed errors and insufficient payloads. Resource status may be unknown in some browsers. Only public catalog/media timing observations from the configured API origin are retained; no private URLs, request bodies or tokens are stored.
- The rolling 60-second summary is recalculated on updates; history is bounded to 60 endpoint samples, 120 resource observations and 30 throughput estimates. Response variation is population standard deviation, not packet jitter. Trend is least-squares response-time slope per second. Unreachable sample ratio includes browser-offline observations even when no actual HTTP request is attempted; public HTTP error count uses exposed statuses only.
- Use Network throttling to cause increasing response time and check both proposed and effective policies with optimization OFF/ON. Collapse the drawer and verify probes continue; reopening does not reset history. Test browser offline, backend unavailable and reconnect independently. Localhost measurements describe the application path and do not measure ISP speed. Small probe and passive-resource estimates have different overhead; do not treat them as interchangeable line-rate measurements.
- Backend tests verify payload limits and trusted-origin Resource Timing headers. SDK tests cover irregular sampling, stale/unknown observations, privacy scope, cache exclusion, cadence, throughput and offline no-request behavior. The earlier risk heuristic is unchanged; a time-horizon forecast and benchmark validation are the next work, not a delivered capability.

## Predictive connectivity

- Run `npm test` and `npm run build`. The forecasting tests use deterministic timestamped traces with linear deterioration, stable and noisy response times, insufficient history, gaps, offline/recovery, the intervention gate and future-only outcome scoring. One synthetic trace (40, 100, 160, 220, 280 ms every two seconds) forecasts 430, 580 and 730 ms at +5/+10/+15 seconds, with a threshold crossing about 11 seconds after the last probe. This is not measured network accuracy.
- Open the floating drawer while the storefront is active. Forecasts require four distinct reachable samples spanning at least six seconds in a contiguous 30-second window; gaps above ten seconds and endpoint failures reset the usable run. Forecasts older than ten seconds are discarded on the next snapshot update. Displayed times are relative to the last probe, not a guaranteed countdown. Hidden tabs may delay snapshot updates.
- On a stable connection, check that forecast points remain below the 600 ms demonstration threshold. Use a controlled gradually increasing latency trace, ideally with automation, to see an early threshold-crossing warning. A single sudden DevTools profile switch is not a gradual prediction test. For a warning with optimization OFF, compare proposed low image policy with effective high policy; switch ON and check effective low without resetting the forecast history. Switch OFF again. If current risk is already elevated, reactive adaptation may also select low quality. Forecasts do not trigger prefetching, request queues or offline execution in this patch.
- The chart draws measured probes (solid) and extrapolated future response (dashed); missing observations are not drawn as zero. Per-horizon confidence labels are based on fit residual, sample count and observed span; they are not calibrated probabilities. A noisy or stale forecast must not trigger preventive media policy. Unreachable endpoints cannot produce a latency forecast.
- Expand outcome tracking after several forecast targets have elapsed. Each issued probe contributes at most one prediction per horizon; score using the first observed probe at or within six seconds after the target. Actual degradation is endpoint response >=600 ms or unreachable. Missing observations and stopped sessions remain unobserved, not counted as correct. Counts are in memory, overlapping, and affected by intervention; use independent controlled trials for accuracy, lead-time and performance claims. Endpoint delay includes server work; sudden disconnection without precursor signals is not reliably predictable.

## Proactive public media

- With optimization OFF, open a product gallery during a gradual, sufficiently confident degradation forecast. The Proactive resources section may propose the alternate low-quality image but must not start speculative requests. No forecast or no eligible image means idle, not a fake prediction.
- Switch ON with a fresh warning and remain on the same gallery view; monitor Network and the proactive panel for the alternate low-quality image. After completion, select the alternate view while the effective media policy is low. A cache read should increment and the image should use a blob URL rather than a second explicit HTTP fetch. A catalog hover/focus can also propose the product's detail crop; it is only reused if still cached when demanded. Moving away, disabling optimization, losing a fresh warning, hiding the tab or going offline cancels outstanding speculative work. Foreground demand does not wait for an in-flight speculative fetch.
- Tests cover priority, budget, private path exclusion, shadow/active execution, abort, demand, response type and size, attempt limits, cache TTL and eviction. Backend manifest preview bytes must match actual public files. No new migration. The memory cache is not a service worker and cannot support a fresh offline page load. Current metrics are not controlled end-to-end performance results.

## Adaptive public API scheduling

- Open the catalog, then the floating monitor's **API scheduling** section. Initial visible catalog and requested product-detail reads are foreground. Since adaptive synchronization, the initially hidden catalog is not loaded; its first visible read is foreground. Subsequent scheduled refreshes are background. Existing public products stay displayed while an optional refresh is deferred or fails; checkout still validates stock and price on the server. Explicit retry of a visible failed initial catalog read is foreground. No extra private API polling.
- In Shadow Mode, the scheduler records its proposed background policy but dispatches reads without adaptive queueing or deduplication. With active optimization, warming-up, unhealthy, offline/hidden and forecast-warning states hold new background reads; foreground reads still dispatch when a slot is free. Recovery drains foreground first and at most one background at once, with one slot reserved from background work. Switching OFF releases the queue; it does not reset counters. Already-running reads are not preempted by a warning. Account, cart, checkout, orders and probes are not scheduled or deduplicated.
- Observe DevTools and monitor while gradually increasing latency under a controlled trace; when the forecast warns while the current state is healthy, wait for the next eligible optional catalog refresh (see the adaptive synchronization policy below). Under active optimization the request should queue rather than dispatch; opening a product detail remains foreground. Restore healthy measurements before the 20-second queue deadline to observe release, or let it expire and verify the existing catalog remains visible with a refresh warning. Repeat with optimization OFF to verify bypass. A sudden profile switch is only a reactive test, not evidence of prediction.
- SDK tests cover early-warning deferral, bypass, switch release, same-key public read coalescing and promotion, independent cancellation, concurrency and recovery ordering, bounded queue and expiry, foreground displacement of optional queued work, no automatic retries and teardown. Metrics count underlying jobs (coalesced counts additional subscribers; deferred counts queue admissions due to limits or policy), not wire requests or proven time savings. Browser caching can change actual network traffic. No new migration or dependencies; the scheduler can defer an attempt further than the adaptive synchronization cadence.


## Adaptive catalog synchronization

- Run `npm test`. The SDK fake-clock tests cover deadline changes before degradation, repeated snapshots, stale data, failure handling, offline pause and recovery, minimum five-second spacing after the last completed/cancelled attempt, switch bypass, single-flight execution, cancellation, foreground refresh and integration with the existing scheduler.
- Open the catalog and the floating monitor's **Catalog synchronization** section. Confirm the first visible request is foreground. Healthy visible state uses 30 s after a completed attempt; forecast warning and warm-up propose 60 s, degrading proposes 90 s. With OFF, effective timing stays at 30 s. In Active Mode, offline or unreachable endpoint pauses optional polling. Hidden route/tab pauses optional polling in both modes. A direct product route does not load the initially hidden catalog.
- With a gradually increasing delay trace, check that the next eligible attempt moves later before the current-state threshold is crossed. A subsequent scheduled background request may still queue or expire under the API scheduler. The displayed due time is eligibility, not a guarantee of dispatch.
- While active, go offline after a successful catalog load. Wait 45 seconds or more; after a monitor update, previously loaded prices/products remain visible with a stale notice. Reconnect and wait for healthy non-warning measurements: one eligible recovery refresh is scheduled with minimum five-second spacing from the last settled attempt, then normal cadence resumes. Browser scheduling can delay all times. Test explicit Refresh now during a pending optional read; it cancels that subscription and uses foreground priority.
- Check account/cart/order routes and hidden tabs: no optional catalog requests while hidden, monitoring continues. Toggle OFF during a warning and verify proposed/effective timing diverges without losing counters. Check checkout price and stock validation as before. No persistent cache or queued writes are added. A successful read indicates response receipt, not a guarantee that inventory cannot change immediately afterward.

## Intelligent public payload compression

- Run `npm test`, `npm run build` and backend `python -m pytest -q`. SDK tests cover fresh predictive/reactive decisions, Shadow Mode, stale/offline rejection, dispatch-time switch state and consistent metadata validation. Backend tests compare raw compressed bytes with baseline JSON, validate encoding negotiation and savings guards, CORS exposure and exclusion of private/error/probe responses.
- Start backend and storefront. In the floating monitor, open **Payload compression**. Healthy network uses the normal request URL. With optimization OFF, a fresh forecast warning can propose Gzip but effective policy stays standard. Toggle ON during the warning and open a product or manually refresh the visible catalog; the next dispatched read should request `wp_encoding=gzip`. The server may fall back to identity if the browser does not advertise Gzip or compression is not useful. Already dispatched requests are not changed by toggling.
- Inspect Network response headers: `Content-Encoding`, `Content-Length`, `X-WebPulse-Raw-Bytes`, `X-WebPulse-Encoded-Bytes`, `X-WebPulse-Compression-Ms`. The browser decodes JSON automatically. Missing/inconsistent headers are counted as unknown, not zero bytes. Compare actual origin-body sizes; disable any external server compression/transformation for a controlled identity-vs-Gzip experiment (or record the actual deployment coding). Do not claim body savings as total network savings; normal proxies may compress independently. Current measurement excludes incomplete/error responses and retains no response body or URL history. No delta transfer, upload compression, or alternate schema in this patch.
- In the seeded isolated SQLite demo, the catalog encoded body measured 1384 B identity vs 448 B Gzip; laptop detail 968 B vs 393 B. These are exact fixture response body sizes from server tests, not end-to-end loading time, throughput or production traffic. Gzip cost is server encoding duration, not a full CPU benchmark.

### Dynamic computation placement acceptance

- With normal network and optimization OFF, load the catalog then search `wireless` and apply price/category/stock/sort filters. Verify the public GET includes encoded criteria and returns the expected rows; clearing all criteria reuses the loaded catalog. Check the monitor's server execution count. With ON, a small eligible catalog may execute locally even in healthy state.
- With optimization ON and a fresh forecast warning or observed degradation, change the criteria after loading the catalog; verify browser placement and no new filtered API request (normal probes/sync may still occur). Simulate offline within five minutes of catalog load and repeat. Confirm price and stock are advisory and checkout still validates online.
- In Shadow Mode, verify the proposed placement remains visible but effective location is server. Switch OFF while a local search is selected; verify the latest criteria are sent to the server. Change criteria quickly or navigate away during an in-flight request: obsolete responses must not overwrite current results. Reconnect and verify the healthy-path cost rule: small eligible catalogs may remain local, while larger catalogs resume server computation.
- Test missing, oversized or expired local snapshots; policy must not claim offline execution. Test empty results, equal price/name ties, special characters and query timeout/retry. Compare both paths using the same catalog snapshot; live changes may legitimately differ. The displayed estimate is not a CPU benchmark, and the server duration includes network/scheduling. The earlier local-only filter is an alternate baseline; do not attribute baseline architecture changes to predictive intelligence.

### Persistent cache acceptance

- Run `npm test`, `npm run build`, and backend tests. Policy tests cover exact public path allowlist, TTL, capacity and eviction; service-worker tests exercise generated manifest and mocked fetch policy (not real browser storage). Test a built storefront with `npm run preview`, not Vite dev, and configure backend CORS for the preview origin. Enable optimization and manually refresh the catalog; open a detail/gallery and wait for persistent writes and the shell installed state. Inspect Application > IndexedDB and Cache Storage. Check that no account/cart/order data or query-specific search results are stored.
- Set browser offline; reload within five minutes of the catalog's last live load. Shell should load, cached catalog/detail copies should be visibly labeled and retain their saved time. Filtering is local only when the existing placement policy permits it; a cached alternate image quality may be shown if the selected variant is unavailable. Unvisited uncached details must show an error, not invented data. The live synchronization counter must not count cache fallback as a successful fetch. Restore network and refresh.
- Turn optimization OFF, wait for shell policy to show bypassed and reload offline: custom storage and shell fallback should be bypassed (normal browser caching may still apply). Turn ON online again; existing unexpired records can be reused. Verify toggling across two tabs, private browsing/storage denial, expired copies, quota errors, and a new build replacing the old shell. Worker generation tests do not validate real IndexedDB transactions, browser lifecycle or offline reload. Do not report an end-to-end performance gain until measured.

### Offline cart recovery acceptance (real browser)

Apply `alembic upgrade head` and verify `alembic check`. Start backend and production preview. Enable optimization, sign in with a demo customer, load the bag online, and add a product. Disconnect using the Network tab (or stop the backend after loading the bag). Keep the tab open; change quantities/remove items, or add a previously cached product from its detail page. Verify the provisional bag and pending local draft; checkout must be paused. Inspect the separate `webpulse-cart-intents-v1` IndexedDB database: it should contain only draft metadata and quantity intents, not credentials, addresses or private API response bodies. Reconnect and wait for a healthy measured endpoint with no warning; confirm one successful recovery and current bag contents. Test a duplicate request with the same identity, a conflicting server cart edit from another tab, OFF mode, manual retry and discard. A discarded frozen draft is not a rollback of a possibly committed server mutation. After an offline reload, authentication is required online before restoring private draft intents; do not expect offline login or payment. Actual browser acceptance is separate from pure policy and API tests.

### Local network laboratory acceptance

Run the opt-in lab build/proxy described in README. Use dummy accounts and the same test dataset. Start with a stable run and check real measured probe times independently of injected delay. For gradual degradation, keep the tab visible and observe forecast and policy changes before/after the measured threshold; a warning is not guaranteed on every run. For sudden outage, confirm new API/media requests fail without reaching the backend, and verify the engine reports endpoint unreachable (not physical browser offline). For unstable and recovery scenarios, verify policy changes and eventual recovery; stop must return new requests to an unshaped path. Open product details/gallery, change search criteria and refresh the catalog to exercise real interventions. For bag recovery, load the bag online first and use a demo account. Test ON and OFF separately with clean state and equal actions; note baseline search architecture and warm/cold caches. The current timeline is approximate, not a benchmark report. Browser DevTools offline is still necessary for complete physical-offline app-shell reload testing.

Automated `networkLab.test.mjs` exercises the profile clock and actual local HTTP proxy with a fixture upstream: request delay, response pacing, raw encoded-body metadata, cookie/origin preservation, outage and recovery, rejected controls and pre-dispatch cancellation. It does not establish live forecast accuracy or browser UX. Scenario changes affect new admissions, and caps are per response, not aggregate network bandwidth. No benchmark results are claimed.

### Controlled HTTP performance benchmark

Run the migrated local FastAPI backend at `127.0.0.1:8000`, with a seeded, unchanged catalog. Stop other test workloads. In a second terminal at the repository root:

```sh
npm run benchmark -w @webpulse/storefront -- recovery 1
```

Choose `stable`, `gradual`, `sudden`, `unstable`, or `recovery`; use 3 repetitions for a preliminary comparison. Runs are sequential, five modes per repetition, at real scenario duration. Recovery with one repetition spends about 375 seconds inside scenario runs, plus setup. No need to run the browser lab server. Open the generated HTML report under `benchmark-results/`; JSON contains raw observations and task outcomes. A partial JSON is saved after each completed run. No reports are committed by default. The test is read-only and sends no private requests. It uses real HTTP responses through the existing loopback proxy and the compiled SDK; it does not measure DOM rendering or real network hardware. Initial warm catalog/detail data is excluded equally from measured runs. The native and local-filter baseline run without monitoring, while reactive masks forecast intervention but still runs forecasting; shadow computes forecasts with interventions off. The local baseline avoids server search, matching the original storefront architecture. Report comparisons must be read together with task completion and image-quality counts; do not claim equivalent visual quality, real-world speedup, or guaranteed outage prediction. The profile is never passed to the predictor. See the project status for measurement boundaries.

### Engine efficiency and report accuracy

The compact 4 KiB active probe replaces the previous 16 KiB body (75% less body per attempt), with a 120 s minimum attempt interval and unchanged 60 s estimate freshness. Fresh passive estimates still suppress active throughput requests; a missing estimate is valid. Ping was already 204 with no body. Smaller samples are noisier and are path-rate estimates, not ISP speed. Deploy SDK and API together. With optimization ON, recent complete catalogs of at most 100 items may compute locally even on healthy measured paths when the estimated CPU cost is at most one quarter of endpoint response time; OFF, unknown state, stale snapshots and larger healthy catalogs retain server execution. Check this alongside warning-triggered placement. Forecast algorithm and cadence are unchanged pending multi-scenario calibration.

Report schema 2 separately labels threshold crossing/unreachability and first degrading engine state, and separates first reachable below-threshold recovery from first healthy engine state. Category counters partition upstream encoded response body bytes (not wire bytes or proxy-generated errors); they cannot distinguish foreground from speculative media or sync from catalog search. The per-kind metrics are conditional on successful tasks. Repeat all scenarios at least three times on an unchanged dataset; compare the old and new recovery reports with identical repetitions. No total-traffic reduction or accuracy gain is claimed until measured.

### Monitor and storefront browser acceptance
- At desktop and narrow widths, open the floating monitor from header and floating button; check Overview, Actions, Recovery and (only in the local lab build) Lab. Tab using keyboard, activate each section, close with Escape and verify focus returns to the toggle. Verify the page stays scrollable and controls remain accessible at short viewport heights.
- Keep a local scenario running while switching sections and closing/reopening the monitor; verify progress and history survive. Compare chart points to observed endpoint samples, verify failed probes appear as separate crosses, not zero latency. Toggle OFF and verify monitoring remains active but interventions bypassed. Activity rows are observed snapshot transitions/counter increases, not a complete execution audit. Confirm all previous catalog, account, bag and recovery controls still work.

### Isolated storefront browser acceptance

From the root, stop any servers occupying ports 8000 and 4173. Activate the backend virtual environment, install the locked npm dependencies (`npm ci` if not already installed), then run:

```sh
source backend/.venv/Scripts/activate  # Windows Git Bash; use bin/activate on Unix
python -m pip install -r tests/requirements-browser.txt
python -m playwright install chromium
python tests/browser_storefront_e2e.py
```

The optional runner builds the **normal** production storefront (not lab mode), creates and migrates a disposable SQLite database, starts loopback-only API and Vite preview processes with an explicit trusted origin, and opens a fresh headless Chromium context. It refuses to run on occupied test ports. Test credentials and address are synthetic. It stops its own processes and attempts strict temporary directory cleanup even on failure. Direct SQLite verification connections are not pooled; transient permission failures are retried for a bounded 5.1 seconds after shutdown. Persistent cleanup errors fail the run and are not ignored. The build updates local ignored `dist` outputs. An installed compatible Chromium can be selected using `CHROMIUM_PATH` instead of the browser download.

The script checks real catalog and search, gallery selection, monitor sections and continued sampling while closed, synchronized optimization controls, registration/address/session cookies, bag edits while the browser is offline, checkout disabled, OFF gate on reconnection, automatic recovery, untrusted origin rejection, checkout replay and inventory/order invariants, order history, logout, public-only cache keys, actual service-worker offline reload, and narrow viewport overflow. It fails on uncaught browser errors. This is a smoke/acceptance suite, not a browser performance benchmark or exhaustive security audit. Lab tab scenario interaction, multi-tab conflicts, PostgreSQL concurrency, production HTTPS cookies and real devices still require independent verification. API regression tests include private no-store responses, cross-account isolation, session revocation, secure-cookie configuration and denied untrusted preflight.

Author environment: 53 API tests (50 existing + 3 security integration), 66 SDK and 38 storefront/lab tests passed. Full storefront build cannot execute without installed Vite/React dependencies; Chromium SDK smoke was also blocked by the environment's browser policy (`ERR_BLOCKED_BY_ADMINISTRATOR`). The new browser runner is syntax-checked, not claimed as browser-passed. Local execution is required.

### Adaptive video acceptance (optional)

Keep the four-product catalog unchanged for comparability. With backend venv active at root, stop ports 8000/4173 and run `WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py`. It adds real H.264 MediaSource playback, short offline buffered continuation, reconnection and video cleanup to existing acceptance checks. A browser without this codec fails explicitly. This does not verify all quality switches or benchmark playback.

For predictive quality switching, start the backend with the lab origin allowed (`WEBPULSE_ALLOWED_ORIGINS=http://127.0.0.1:4174`), build with `VITE_NETWORK_LAB=1 npm run build`, run `npm run lab -w @webpulse/storefront`, open `http://127.0.0.1:4174/#product/laptop`. Set optimization ON, start Recovery in monitor Lab, and click Watch video around scenario time 20 seconds (36s clip). Monitor Actions / video metrics should show the next-fragment policy, actual appended quality and playable buffer. Warning-driven switching requires actual sampled forecast warning; if warning arrives too late or bandwidth is insufficient, stalls are expected. In outage, buffered content continues only until exhausted. Reconnection permits new fragments. Repeat with OFF in a fresh browser context and matching start time. Inspect actual metrics rather than assuming better playback. Pause/close prevents new fetches; an admitted request may finish and its bytes still count. No video persistent cache. Existing benchmark command does not test video. A dedicated repeated video workload remains pending.

Demo sources are generated from existing illustrations. To provision an authorized local video instead, install FFmpeg and run `python scripts/build_product_videos.py --source laptop=path/to/clip.mp4` (quote paths with spaces); include multiple `--source PRODUCT=FILE` arguments to preserve custom sources for other products. All four demo sets are regenerated; output is silent and 36 seconds. Review generated changes and rerun tests. No public upload API or admin upload interface.

### Browser acceptance cleanup regression

User Windows video acceptance log: production build succeeded (132 modules), all eight functional acceptance groups printed PASS, then temporary SQLite cleanup failed with WinError 32. Exact lock holder unknown. Test-only cleanup now retries transient permission failures and direct verification uses NullPool. Run `python -m unittest discover -s tests -p test_browser_cleanup.py` for cleanup regressions, then `WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py` for the complete Windows acceptance rerun. A final PASS requires successful directory removal. Do not delete the application database.

### Isolated Chromium video benchmark
Stop existing servers on ports 8000 and 4174. From project root with the backend virtual environment active, npm dependencies installed, and optional Playwright Chromium installed:

```bash
python -m unittest discover -s tests -p test_video_benchmark_metrics.py
python tests/browser_video_benchmark.py recovery 1 laptop
```

Use `recovery 3 laptop` for preliminary repeated results, or select `stable`, `gradual`, `sudden`, `unstable` and any of `laptop`, `headphones`, `monitor`, `keyboard`. The runner builds the SDK and a separate local-only video page, creates an isolated migrated SQLite database, starts the backend and shaping proxy, launches a fresh Chromium context per mode and writes reports to `benchmark-results/`. Do not deploy `dist-video-benchmark`. Regular `npm run build` remains unchanged. No external traffic or private writes in the workload. Standard has monitoring but fixed high-quality buffering, Reactive masks forecast video intervention, Predictive uses the full policy. The scheduled profile does not enter the SDK. Playback starts at a fixed scenario-specific offset, with 65s observation limit (ends sooner if completed). Compare completion and played duration alongside startup, stalls, quality and payload. Conditional medians exclude unstarted/unfinished runs. Proxy counts cover active profile only; video bytes cover the session. Per-response cap, not shared WAN; local headless playback, not whole storefront or actual field conditions. Wholly unplayed fragment bytes and received-but-not-attributed-to-append bytes are limited waste proxies, not exact unused wire data. Partial JSON retains completed cases if infrastructure fails; final report requires successful process/database cleanup. No benchmark result is pre-generated.

### Intelligent video buffering regression and comparison
Run `npm test`, `npm run build`, `python -m unittest discover -s tests -p test_video_benchmark_metrics.py` from root (backend venv active). The controlled fetch/MSE doubles exercise the actual stream loop for complete-fragment retention across unreachable state, guarded partial cancellation with byte reconciliation, near-complete retention, OFF admission and pause without autoplay. They do not decode video or establish browser timing. Run `WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py` with ports free to verify actual Chromium integration. Then run `python tests/browser_video_benchmark.py recovery 1 laptop` with ports 8000/4174 free. New schema 2 reports measured-delivery adaptation in both active modes; Standard stays fixed 720p. Compare like-for-like with the old report (predictive 494,508 body bytes, 23.661s stalls, 36s played; Standard 577,186 bytes, 21.648s stalls). Inspect actual completion, stall duration, quality mix, peak sampled buffer, warning-selected fragments, extra lookahead and cancelled/failed/residual received bytes together. Eight seconds is a target, not a promise. Repeat at least three times, preferably all network profiles; retain regressions rather than selecting favorable runs. No production or field-network claim from these local runs.

### Expanded catalog validation

`python -m pytest -q` in `backend/` covers the original four-product fixture plus dedicated isolated expansion tests: 32 product/inventory rows, eight categories of four products each, preserved original and edited expanded stock/prices, insert-only rerun, rollback on conflicting product IDs, server search/sort/stock, exact media response lengths and specifications, and gzip semantic equivalence. `npm test` includes browser filtering and cache path/entry eligibility on all 32 fixture identities. The author measured an isolated four-product unfiltered API response of 1,384 B raw / 448 B gzip, and 32 products of 11,596 B raw / 2,180 B gzip. These are actual API body sizes, not browser performance. New images are generated illustrations with a detail crop; check gallery visually in Chromium. All original media files and video files remain unchanged.

To test expanded storefront without writing to the user's database, stop services on ports 8000/4173 and run from root with the backend venv active:

```bash
WEBPULSE_TEST_EXPANDED=1 WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py
```

This runner still verifies the existing original product checkout and offline cart; additionally checks 32 cards, eight categories, Smartphones filtering, Orbit Pro specifications and detail gallery, and 32 cards on offline shell reload. Browser performance and layout on the larger catalog require local execution. The author environment lacks installed Vite/React dependencies, so no new full production build or expanded Chromium acceptance pass is claimed. The default E2E fixture and isolated video benchmark retain the four original products. Before running historical HTTP benchmarks, confirm the target backend's catalog size and use the same four-product fixture for comparisons. New workloads must be reported separately. Cache size/entry limits are not increased; eviction is expected when browsing more than the bounded cache can hold.

## Comprehensive benchmark validation

Run from the repository root with the backend venv, locked npm dependencies, and Playwright Chromium installed. Stop existing servers on ports 8000 and 4174. No production/developer database is used. Default runs all five scenarios (stable, gradual, sudden, unstable, recovery) against three separate workloads: original four-product HTTP, expanded 32-product HTTP, and isolated browser video. Each case executes the existing runner and retains its raw HTML/JSON/partial JSON. The HTTP benchmark uses the existing category-query and original product image tasks; it does not load all 32 images or represent full-storefront rendering. Video defaults to the laptop clip.

```bash
python tests/comprehensive_benchmark.py --repeats 1
# Optional focused recovery confirmation with three repetitions per mode
python tests/comprehensive_benchmark.py --scenarios recovery --repeats 3
# Optional video-only profile sweep
python tests/comprehensive_benchmark.py --workloads video --repeats 1
```

The default 15 cases contain 65 runs (50 HTTP, 15 Chromium). One repeat is a preliminary sweep, not statistical validation. At least three repeats are recommended for a stronger controlled comparison. Do not run simultaneous suites, edit code/data, or run other heavy tasks during measurement. The suite creates a new timestamped directory in ignored `benchmark-results/validation-*`; `index.html` links to all case reports, `summary.json` holds calculated summaries, and each case contains untouched raw evidence. Completed cases are checkpointed; an interrupted suite remains incomplete, with raw partial evidence retained. A new invocation starts a new suite (no automatic resume). Failed playback/tasks are measured outcomes, not suite infrastructure errors. The suite checks report mode/repetition completeness, catalog count/reference consistency, schedules, selected clip, and final/partial equality before including a case. All modes share the same scenario and workload within a case. No pooling across the three workload types. Forecast accuracy/recall/precision are calculated from pooled scored probes only; overlapping forecast horizons are not independent trials. Quality and failure rates must accompany latency and payload comparisons. Negative reductions are retained. The proxy is request-admission/per-response shaped, not aggregate network emulation. No statistical confidence intervals or field claims.

Regression checks: `python -m unittest discover -s tests -p test_comprehensive_benchmark.py`. Existing single-case commands remain supported. `WEBPULSE_BENCHMARK_OUTPUT` optionally redirects both existing runners to a specified output directory; the suite sets it for each case.

## Operator catalog administration

Run `cd backend && python -m pytest tests/test_admin_catalog.py -q` in the virtual environment. Tests cover disabled-by-default behavior, separate login/session revocation, cross-origin and anonymous rejection, actual image decode/encode and public media metadata, invalid/oversized uploads, stock-version conflicts, hiding, category creation and credential rotation. Database and uploaded assets are isolated. Run the full backend regression suite with `python -m pytest -q`.

Manual acceptance (real backend origin, not the Vite port): configure a new operator password hash per README; verify `/admin` login, add a category, add a product with both image views/specifications, inspect it in the normal storefront, switch WebPulse ON during degradation and verify the low variant, change price/stock, replace images and verify new URLs, hide and re-publish, and sign out. Attempt an edit from a stale form after a checkout and expect a conflict. Check the browser cookie and private response headers. Hidden images remain public and cached public catalog data may be stale. Do not run these mutations on the benchmark fixture database.

Admin form compatibility: open the exact configured admin origin in a fresh browser tab and reload the login page after restarting the backend. The admin page must return `Referrer-Policy: same-origin`; a native form POST must send the exact configured Origin and receive a 303 for valid credentials. Missing, `null` and foreign Origin values must still receive 403. Test login, product submission and logout with actual browser forms; HTTPX header injection alone does not prove browser behavior.

### Uploaded adaptive video

`cd backend && python -m pytest -q tests/test_admin_catalog.py` covers authenticated multipart upload, cross-origin denial, invalid/oversized input, absent encoder, real FFmpeg high/low encoding (3-second synthetic input normalized to 4 seconds), persisted manifest and exact static asset sizes, stale revision rejection, replacement, gallery edit preservation, and removal. FFmpeg-dependent lifecycle test skips if executables are missing. `npm test` checks the client upload manifest allowlist, aligned fragment count and immutable rendition paths. Manual browser acceptance: sign in, create a hidden product, upload a short MP4, publish, open its detail page and Watch video; inspect playback, quality switches under the Network Lab, removal and replacement. Production build and browser upload playback must be verified on the developer machine.

### Operator media galleries and timeline normalization

Backend regression suite covers multi-image append with atomic invalid-input rejection, cover and removal, stale version and Origin rejection, image limits, and actual FFmpeg encoding of VFR MP4 containing MP3 audio, animated GIF, standalone MP3, MOV, MKV, WebM and AVI. Per-fragment checks verify 30 video packets, a starting keyframe, aligned presentation times, and matching AAC packet timings between renditions. Existing silent upload/replacement tests remain. `npm test` covers dynamic muxed codec validation, including mismatched codec rejection. `python tests/browser_uploaded_media.py` requires prior `npm test`, FFmpeg and Playwright Chromium; it checks actual H.264/AAC streaming with forced high/low/high switches. The author's Chromium local navigation was blocked by policy (ERR_BLOCKED_BY_ADMINISTRATOR); browser acceptance must run on the developer machine. Full frontend build was blocked by missing installed Vite types in the author environment.

### Network Lab cancellation regression

Run `node --test frontend/tests/networkLab.test.mjs` from the repository root. The cancellation test observes actual proxy admission before destroying the HTTP client, avoiding a race between a short client timeout and request delivery. It waits beyond the admitted delay and asserts no upstream dispatch, one failed catalog request and zero completions. No runtime proxy changes.

### Unified product media gallery

Run `npm test` and `npm run build` from root, then stop both development servers and run `WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py` with the backend venv active and Chromium installed. The gallery regression checks image-first ordering, validated/deduplicated uploaded clips, legacy bundled clip fallback, disabled/removed media, bounded navigation and fallback selection. Browser acceptance checks thumbnail selection and Previous/Next, no video element before Watch video, playback/recovery and player removal when moving back to an image. Manually test a product with multiple uploaded images and clips (including audio), and check mobile thumbnail scrolling. Main image uses existing effective quality; lazy thumbnail images use the existing low variant even with optimization OFF, so prior benchmark data must not be described as measuring the new gallery's browser traffic. Existing streaming and network policies unchanged. Author build blocked by absent installed Vite types; browser integration unverified locally.

### Persistent saved products and private-page continuity
Stop local servers, activate the backend environment, install existing locked npm/browser dependencies if needed, and run:

```bash
npm test
npm run build
WEBPULSE_TEST_SAVED=1 python tests/browser_storefront_e2e.py
```

The optional test uses a disposable migrated database and a fresh Chromium context. It verifies previously loaded profile/addresses/orders while offline, an IndexedDB save intention, no server mutation with the tab closed, and automatic same-account replay after reopening online. It does not establish background execution when all tabs are closed, or persistence across a full browser process restart. The browser must retain origin storage. Test with two different accounts and a stale server version before deployment. Existing 24-hour cart eligibility and new saved-list eligibility are separate; no private account responses are persisted. Author environment: backend 76 tests and JavaScript 126 tests passed; full Vite build blocked by missing `vite/client`, Chromium acceptance not executed.

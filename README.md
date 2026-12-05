# WebPulse — PulseStore & Network Intelligence

WebPulse is a browser-side network intelligence SDK. PulseStore is its demo storefront. Monitoring and decision calculation continue in both switch states; the switch gates only intervention.

## Run locally (Windows Git Bash)

Prerequisites: Node 20.19+ (or 22+), npm, Python 3.11+.

Terminal 1, from the extracted `WebPulse` directory:

```bash
cd backend
python -m venv .venv
source .venv/Scripts/activate
python -m pip install -r requirements-dev.txt
python -m alembic upgrade head
python -m uvicorn app.main:app --reload --port 8000
```

On Linux/macOS use `source .venv/bin/activate` instead.

Terminal 2, from the extracted `WebPulse` directory:

```bash
npm install
npm run build -w @webpulse/core
npm run dev
```

Open http://localhost:5173 . API docs: http://127.0.0.1:8000/docs .

Tests from repository root: `npm test` (SDK and catalog filtering/sorting). Backend: `cd backend && python -m pytest -q` with the virtual environment activated. Production frontend build: `npm run build` from root.

## Database configuration

The default is a local SQLite file (`backend/webpulse.sqlite3`, ignored by Git). Alembic manages the application schema and seeds the original four demo products. Run `python -m alembic upgrade head` before starting the backend; repeat upgrades do not reseed or overwrite data.

For PostgreSQL, create a database and a role with permission to create tables in its schema. In Git Bash, set the connection URL in the backend terminal before migrations or startup:

```bash
export WEBPULSE_DATABASE_URL='postgresql+psycopg://USER:URL_ENCODED_PASSWORD@localhost:5432/webpulse'
python -m alembic upgrade head
python -m alembic current
```

Use your actual credentials, URL-encode special characters in the password, and never commit them. The backend does not automatically load `.env` files. The variable must be set in every new backend shell (or configured in the deployment environment). Do not downgrade a database containing valuable data: the initial downgrade drops all application tables. Switching database URLs does not migrate data between databases.

Database readiness: http://127.0.0.1:8000/health/database . The existing `/health` and `/api/network/ping` remain independent of database queries. Product list and media contracts are unchanged; `/api/products/{product_id}` and `/api/categories` are new read-only endpoints.

## Initial demo

Default is Shadow Mode (optimization OFF). Endpoint probes continue every five seconds after the previous probe completes. The risk score is an initial uncalibrated heuristic; it needs three successful samples for normal classification. In Chromium DevTools, throttle the connection or block `/api/network/ping` (keep the image endpoint available). Observe a low-quality proposal. Toggle optimization ON to apply that image policy and OFF to restore the standard policy; the sample history must remain. A failed endpoint does not prove physical network failure. Existing images may remain browser-cached, and changing variants may cause a new image request. This is not a measured bandwidth-saving result.

## Scope

Responsive PulseStore storefront, database-backed catalog, customer accounts, demo checkout and orders, independent SDK, live network monitor, statistical forecasts, adaptive media, public-read scheduling and catalog refresh. Not a production store or validated predictor. The application includes persistent public caching, offline action recovery, a service worker, reproducible network simulations, a dedicated intelligence workspace, adaptive video preview and same-origin cloud deployment configuration. The latest security and workspace changes require browser acceptance before rollout. Product artwork is illustrative, not real product photography.

See [architecture](ARCHITECTURE.md), [coding standards](CODING_STANDARDS.md), [development history](WEBPULSE_PROJECT_STATUS.md) and [test procedures](docs/TESTING.md).

## Current deployment and acceptance

The previous release is deployed on Render with Neon PostgreSQL and private Backblaze B2 media storage. The latest source includes Gmail email verification and login OTP, password recovery, Cloudflare Turnstile, persistent rate limits, admin TOTP, a dedicated intelligence workspace and adaptive muted video previews. These changes require local browser and production acceptance before rollout. The development history records earlier milestones, not a current readiness checklist.

- [Authentication configuration](docs/AUTHENTICATION_HARDENING.md)
- [Intelligence workspace and adaptive playback](docs/INTELLIGENCE_WORKSPACE.md)
- [Cloud media storage](docs/CLOUD_MEDIA_STORAGE.md)
- [Render deployment](docs/RENDER_DEPLOYMENT.md)
- [Local release verification](docs/RELEASE_VERIFICATION.md)

Controlled benchmark evidence is from earlier local simulated network runs, not the latest cloud deployment. Forecasts estimate application-path response degradation, not every abrupt internet failure.

### Product catalog

The catalog supports combined category/search/price/availability filters. Product links use hash routes (for example `/#product/laptop`), so refresh and static deployment do not require a server-side rewrite. Detail responses include known demo specifications and measured media metadata, without sending this extra payload in the collection response. The gallery uses the SDK's effective high/low policy, which preserves standard media in Shadow Mode. Stock labels reflect the inventory read at request time, not a reservation. See `docs/TESTING.md` for acceptance checks.

### Customer account setup
To initialize the account schema, run `python -m alembic upgrade head` from `backend/`. Open `http://localhost:5173/#account` after starting both services. Authentication uses a revocable opaque cookie through a same-origin Vite proxy, not browser localStorage. For production use an HTTPS same-origin reverse proxy for `/api/account`, set `WEBPULSE_SECURE_COOKIE=true` and `WEBPULSE_ALLOWED_ORIGINS` to the exact deployed storefront origin. The environment example is illustrative; export variables in the shell. Local demo mode uses a process-local limiter; hardened authentication uses database-backed counters, Turnstile and email OTP. See [authentication configuration](docs/AUTHENTICATION_HARDENING.md).

### Shopping workflow

Sign in, add a saved delivery address, open a product and select **Add to bag**. Visit `/#cart` to update quantities and place a demo order, then `/#orders` to view order history. There is no real payment or delivery. Apply `alembic upgrade head` before running the backend. Cart and order routes require the same first-party proxy and no-store policy as accounts. If checkout loses its response, retry the same attempt or check order history before submitting again.

### Network intelligence

The intelligence workspace combines endpoint probes with public resource timing and an optional 4 KiB application-path throughput probe. It shows rolling response statistics, trends, unreachable samples and observed HTTP errors. Monitoring and risk calculation continue in Shadow Mode; the switch gates optimization only. See `docs/TESTING.md` for measurement definitions and manual throttling checks. The risk heuristic and statistical forecasts are not yet validated on representative network traces.

### Connectivity forecasts
The intelligence workspace displays 5, 10 and 15-second application-endpoint response forecasts once sufficient fresh history exists. Forecasting continues with optimization disabled; the switch gates the preventive image policy. The forecast quality labels and 600 ms demonstration threshold are heuristic, and outcome counters are session-local. See `docs/TESTING.md` for deterministic test traces and browser acceptance steps. This is not a validated internet-outage prediction model.

### Proactive public media

WebPulse now proposes context-aware, budgeted prefetch of likely next low-quality product images when a fresh degradation forecast is available. The intelligence workspace exposes the plan, execution outcome, body bytes and cache reuse. Shadow Mode never starts speculative downloads; Active Mode may fetch one eligible public image at a time and reuse it from a small, expiring in-memory cache. Dynamic/private APIs and offline page reload are outside this feature. See `docs/TESTING.md` for the acceptance scenario and limits.

**Adaptive API scheduling:** The intelligence workspace reports proposed and effective public-read policy, queue depth and outcomes. Active mode can defer optional catalog refreshes before predicted degradation while foreground product reads receive priority; Shadow Mode dispatches normally. Private account and shopping mutations are never queued by this scheduler. See `docs/TESTING.md` for reproducible checks and limits.


### Adaptive catalog synchronization

The SDK now owns a completion-anchored, single-flight public catalog refresh loop. In Active Mode it proposes 30 s healthy, 60 s forecast/warm-up and 90 s degrading intervals, and pauses optional reads for offline/unreachable or hidden contexts. The existing public API scheduler can delay or expire an eligible background attempt further. Shadow Mode uses the normal 30 s interval while the catalog is visible and continues calculating the proposed policy. The catalog retains the last successful result with a stale notice after 45 s, and explicit refresh remains foreground. The intelligence workspace reports proposed/effective cadence, last successful refresh and recovery counters. This is read synchronization, not persistent offline write reconciliation.

### Adaptive public JSON compression

The SDK proposes Gzip for fresh predictive warnings or observed degradation. At actual public catalog/detail dispatch, Active Mode adds `?wp_encoding=gzip`; Shadow Mode keeps the original URL. The browser supplies `Accept-Encoding` and transparently decodes the response. The API only applies its explicit Gzip policy to successful public product JSON, with level 3, 512 B–512 KiB input, at least 64 B and 10% body savings. Existing compact JSON schema is unchanged. The monitor reports validated origin response body sizes, Gzip request/response counts, unknown measurements and server encoding time. It does not claim wire-byte or elapsed-time savings; TLS, headers, intermediaries and caching are separate. Account, cart, order, probe and error responses are excluded. No new dependency or migration.

### Dynamic computation placement

Use search, category, price, availability or sorting controls with the catalog loaded. Normal conditions and Shadow Mode execute criteria through the public `GET /api/products` API; Active Mode can switch to the loaded catalog when a fresh degradation warning, observed slowdown or disconnection makes local execution preferable. The intelligence workspace displays proposed/effective location and completed execution metrics. A local query uses a complete in-memory catalog (up to 500 items and five minutes old); stale prices and stock are advisory. Clearing criteria returns the loaded featured catalog without a new computation request. The server-side query is a new explicit baseline; the previous storefront filtered locally, which should be included as an alternate benchmark baseline. Checkout, authentication and mutations remain server-authoritative. Persistent public caching and bounded offline shopping actions are described below.

### Persistent public cache and offline shell

Optimization is remembered on this browser (default OFF for a new browser); the same-origin tabs synchronize the setting. In Active Mode, successful unfiltered public catalog/detail responses and verified WebP images are stored in IndexedDB. Prefetched images are persisted when their validated transfer completes. Catalog copies expire after five minutes, media after 24 hours, with oldest-write-first eviction (2 MiB payload budget, 256 KiB per entry, 64 entries). Failed catalog reads may restore a retained copy without advancing its original timestamp or marking a successful synchronization. Private APIs and filtered search results are not persisted. OFF bypasses custom cache reads/writes without deleting retained copies. Normal browser HTTP caching is independent.

For offline reload, build with `npm run build` and use `npm run preview` (localhost or HTTPS; root path deployment). Enable optimization, refresh the catalog, visit product details/gallery and wait until the floating monitor shows the app shell installed. The generated versioned service worker caches only the static shell, not API requests. Verify the worker is active and controlling the tab in DevTools Application before testing offline reload. Data that was not loaded or prefetched, expired catalog copies, and private account/cart/checkout remain unavailable offline. Vite development mode does not install a service worker. Offline bag and saved-product intents use separate account-scoped stores and replay only after session verification.

### Offline bag recovery

With optimization enabled, a signed-in customer who already loaded a live bag in this tab can save quantity changes locally during a connection failure. The separate IndexedDB draft stores explicit quantity intents only, not private API responses or credentials. Reconnection can replay the draft atomically with cart version and account checks and an idempotency receipt; conflicts need review. After reload, online account verification is required before accessing the draft. Checkout and payment always require connectivity. Apply the `cart_recovery` migration before running the application. See `docs/TESTING.md` for acceptance checks.

### Local Network Simulation Laboratory

For controlled demonstrations only, start the backend from `backend/` with the lab origin explicitly trusted:

```bash
WEBPULSE_ALLOWED_ORIGINS=http://127.0.0.1:4174,http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173 python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

From the project root (Git Bash), build the opt-in lab variant and serve it through the loopback proxy:

```bash
VITE_NETWORK_LAB=1 npm run build
npm run lab -w @webpulse/storefront
```

Open `http://127.0.0.1:4174`, then open the floating monitor and select a scenario. Start/Stop controls remain available during simulated backend outages. The proxy forwards `/api/` and `/media/` to local port 8000 and serves the built shell locally. It applies an admission-time delay and per-response downstream body rate cap, or blocks new backend requests before dispatch. Existing requests admitted before a profile change may finish. The browser's physical connection and `navigator.onLine` are not modified; the engine detects endpoint unreachability from real probes. Use browser DevTools for complete device-offline/reload testing. The proxy preserves cookies, request origin and encoded response bytes; it does not log request content. Controls are loopback-only and origin/header checked. Do not deploy the lab server or a lab build publicly. Normal `npm run build` without `VITE_NETWORK_LAB=1` restores the standard application.

The monitor shows current injected settings, response counters, forwarded body bytes and a bounded, approximate observed-state timeline. Profile settings are not prediction inputs. These counts include admitted requests during the selected run; late completions may still update a finished run until a new run replaces it. They exclude headers, transport overhead, shell and lab control traffic. Clear test-site storage/use fresh browser profiles for comparable runs, and keep catalog data and user actions equal. This is a controlled application-path emulator, not a calibrated WAN emulator or completed performance benchmark.

### Product video demonstrations

Open any seeded product and select **Watch video**. The silent 36-second demonstration uses aligned 720p/360p fragmented MP4 assets and the same WebPulse forecast/observed-state signals. View live video session metrics on the product page or Monitor → Actions. OFF uses the standard 720p buffer policy. ON can request upcoming 360p fragments ahead of a warning and continue buffered playback during endpoint unavailability. Browser H.264 MediaSource support is required; no persistent video cache. See `docs/TESTING.md` for optional browser video acceptance and source encoding. Videos are demonstration illustrations, not real product footage; no new catalog entries or commercial payment features.

### Video playback evidence (local only)
With Playwright Chromium installed and backend venv active, stop existing backend/lab servers and run `python tests/browser_video_benchmark.py recovery 1 laptop` from the root. The dedicated benchmark builds separately from the storefront, uses a temporary database and compares real standard, reactive and predictive video playback under the same network profile. See `docs/TESTING.md` for scope and report limitations. Use three or more repetitions for preliminary comparisons; the actual outcomes depend on measured execution.

Video buffering uses recent actual fragment delivery to avoid running out of playable media, guarded high-to-low replacement, completed-fragment retention and recovery hysteresis. Both active video benchmark modes use this cost policy; only Predictive enables forecast-driven extra lookahead. Re-run the schema 2 browser benchmark to measure any gain rather than assuming the previous results still apply.

### Expanded PulseStore demonstration catalog (optional provisioning)

The migrated database deliberately retains the original four-product fixture for reproducible historical benchmarks. To enable the 32-product, eight-category demonstration storefront, run from the backend directory with the backend virtual environment active:

```bash
python -m alembic upgrade head
python -m app.modules.products.provision_catalog
```

The command uses the configured `WEBPULSE_DATABASE_URL` (default: local `backend/webpulse.sqlite3`). Check the target before provisioning; it inserts fictional products and inventory, not real merchandise. Run once while the application is stopped; rerunning is insert-only, does not reset existing stock, price, description, active status or sort order, and rejects category/product identity collisions or missing inventory in one transaction. It does not change customers, carts or orders. A fresh migrated database will have 32 products, eight categories, and two initially unavailable products; a customized database may differ. There is no new schema migration. The 28 additions include original vector-style illustrative artwork, 2 gallery views with high/low WebP variants per product, and fictional specifications. Four existing product videos remain unchanged. Images are not photos and specifications/prices are demo data.

The optional isolated expanded browser acceptance run is `WEBPULSE_TEST_EXPANDED=1 WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py` from the root with servers stopped. It provisions only the runner's temporary database and checks category filtering, a new product's specifications/gallery, and the existing shopping, video and offline-reload flows. The default run still uses four products. Keep a separate four-product database for historical HTTP benchmark comparisons; a benchmark against the expanded catalog is a new workload, not a like-for-like comparison with the original reports. The video benchmark uses its own temporary fixture. Existing cache caps and lazy media loading are unchanged; not all 128 image variants can be retained at once under the 64-entry cap.

Committed image files do not require Pillow at runtime. To regenerate only the new artwork and associated manifest entries, optionally install Pillow in a development environment and run `python scripts/build_expanded_catalog_media.py` from root. Review the diff; encoder versions may change output bytes. Do not regenerate original benchmark images or videos merely to expand the catalog.

### Operator catalog administration

A separate, server-rendered admin panel is available at `http://127.0.0.1:8000/admin` after configuration. It is disabled by default, not a customer role, and does not require the React dev server to be running. Stop the backend before setup. From `backend` in the active virtual environment:

```bash
python -m pip install -r requirements-dev.txt
python -m alembic upgrade head
python -m app.modules.admin.credentials
```

Enter a unique 12–128 character password twice. Copy the resulting scrypt hash, not the password, into the following shell environment variable (single quotes preserve dollar signs):

```bash
export WEBPULSE_ADMIN_PASSWORD_HASH='PASTE_GENERATED_HASH_HERE'
export WEBPULSE_ADMIN_ORIGIN='http://127.0.0.1:8000'
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open the exact configured origin and `/admin`, sign in and add products/categories or edit existing products. Stock edits use inventory-version concurrency checks. Hidden products are excluded from the live catalog but are not deleted. Upload a primary image and optional detail image (JPEG/PNG/WebP, 5 MiB and 16 MP maximum per input); each is decoded and re-encoded as high (up to 960 px longest edge) and low (up to 240 px) WebP with bounded encoded sizes. Metadata/specifications are stored in the database; generated names are immutable and compatible with existing resource policies. Existing gallery is retained when both image fields are empty. Changing a seeded demo's primary image removes its original demo video association; Video and audio uploads use the separate media forms described below. Uploaded image URLs are public even for hidden products. Do not upload private content.

Use the expanded demo provisioning command only before editing seeded products; reruns can reject changed demo identities. Uploaded files are stored in `backend/media/upload-*.webp` and intentionally excluded from Git. Back up the database **and** these files together; keep old files for cached references until an explicit safe cleanup strategy exists. Public catalog cache can retain an older snapshot until refresh/expiry. For deployment, configure a durable media filesystem, HTTPS, `WEBPULSE_SECURE_COOKIE=true`, the exact external admin origin, a secret-manager password hash and reverse-proxy body/rate limits; single-process authentication rate limiting is not distributed. The production deployment uses private B2 media storage and Neon PostgreSQL; see [deployment configuration](docs/RENDER_DEPLOYMENT.md).

### Upload product videos from administration

Install trusted, maintained FFmpeg and FFprobe executables (with `libx264`) on the backend host PATH. Check `ffmpeg -version`, `ffprobe -version`, then migrate with `python -m alembic upgrade head` in `backend`. Keep the normal administrator password and exact origin configuration.

Save a product with its images first, then open its Edit page. The separate Product video form accepts MP4/MOV (25 MiB maximum, 2–60 seconds, up to 3840 pixels per edge and 8,294,400 pixels total). Save as Hidden first if you want to review before publishing. Upload/replace transcodes synchronously to silent H.264 720p and 360p at 15 fps, with aligned two-second fragments. The final frame may be extended by less than two seconds to complete the last fragment; aspect ratio is preserved with padding. Original uploads are temporary and not kept. No audio, arbitrary URL import, general streaming server, or background processing. One encoding per backend process; use one operator/worker for the local demo. Each encoder invocation is time-bounded; a reverse proxy must permit the bounded request size and processing time. Use current trusted FFmpeg builds and isolate resource-intensive encoding before exposing this to production traffic.

The product details API supplies the actual manifest; the existing Watch video player uses it and preserves predictive buffering/quality switching. A browser with H.264 MediaSource support is needed. Bundled demo videos remain unchanged unless explicitly removed or their original image association changes. Removing/replacing an uploaded video changes only the product association; old immutable URLs remain publicly accessible to avoid interrupting active sessions. Hidden products' media are not private. Back up uploaded `backend/media/video/upload-*` directories with the database, do not commit them, and plan storage limits and offline orphan cleanup. No automatic garbage collection. Replacing a gallery does not remove an explicitly uploaded video. Prior benchmark reports measured the bundled laptop clip, not arbitrary uploads.

### Operator media galleries

On an existing product's Edit page, **＋ Add images** appends 1–4 static images at a time (up to 12 total, 5 MiB and 16 MP each). JPEG, PNG, WebP, BMP, TIFF and single-frame GIF are re-encoded as immutable high/low WebP. Choose a cover or remove other images without editing stock. The original primary/detail fields still replace the image gallery when a primary is supplied. Save new products with a primary image first, then open Edit to add media.

**＋ Add media** appends one clip per request (up to six uploaded clips per product). MP4/MOV, animated GIF, WebM/MKV, AVI and MP3 are supported when decodable, with the server's FFmpeg/FFprobe. Each upload is limited to 25 MiB, 60 seconds, and 8.3 MP video; inputs with non-finite or missing duration are rejected. Output is constant 15 fps, aligned 2-second 720p/360p H.264 fragments. Audio, if present, is converted to AAC-LC (48 kHz stereo, 64 kbps target) in both renditions. MP3-only clips have a plain background; GIF plays one iteration. Both tracks start at zero (unusual input track offsets are not preserved). Short clips are padded to at least two seconds; the final partial segment is padded with the last frame/silence. Customers can explicitly choose playback; eligible healthy connections can start a bounded muted preview in Active Mode. Audio starts muted. The legacy replace button replaces the first uploaded clip; remove operates on the selected clip. No runtime download of the original input is needed.

Previous single-video JSON and bundled demos remain readable; no schema migration is required. Gallery writes still require an authenticated operator, trusted Origin, bounded multipart body and current inventory version. Old immutable files remain after unlink/replacement, so back up the DB and media together and plan storage maintenance. No unbounded uploads, SVG, animated image-as-image, external URL/playlist input, separate soundtrack mixing, or guarantee for every possible codec. Browser audio/video switching requires compatible H.264/AAC MediaSource support. Existing four silent benchmark clips and engine policies are unchanged; historical metrics are not evidence for new uploaded clips.

Verification: `npm test`, `npm run build`, and from the root with the backend venv active `python tests/browser_uploaded_media.py` (Playwright Chromium plus FFmpeg/FFprobe). The latter uses temporary generated media and actual streaming code, forces high/low/high selections, and verifies full playback. It does not require or modify a live database. Test the real admin/storefront manually as well.

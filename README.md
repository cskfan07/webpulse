# WebPulse — Database & Backend Foundation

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

Tests from repository root: `npm test`. Backend: `cd backend && python -m pytest -q` with the virtual environment activated. Production frontend build: `npm run build` from root.

## Database configuration

The default is a local SQLite file (`backend/webpulse.sqlite3`, ignored by Git). Alembic creates eight application tables and seeds the original four demo products. Run `python -m alembic upgrade head` before starting the backend; repeat upgrades do not reseed or overwrite data.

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

Database-backed catalog, basic search, API probe, independent SDK, live engine panel, initial risk heuristic and image-quality intervention. Not a complete store or validated predictor. No checkout or account APIs yet, offline cache, sync, service worker, benchmarks, deployment or security hardening yet. Product artwork is illustrative, not real product photography.

See `ARCHITECTURE.md`, `CODING_STANDARDS.md`, `WEBPULSE_PROJECT_STATUS.md`, and `docs/TESTING.md`.

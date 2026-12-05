# Release verification

## Isolated manual authentication and storefront check

Use a separate development Turnstile widget authorized for `localhost` (Managed mode). Do not replace the live widget. Use a dedicated test customer email and never copy production customer records to the demo database. Stop any existing local server first.

From `backend/` in Git Bash with the virtual environment active:

```bash
set -a
source .env
set +a
export WEBPULSE_DATABASE_URL='sqlite:///./webpulse-jury-test.sqlite3'
export WEBPULSE_MEDIA_STORAGE=local
export WEBPULSE_AUTH_HARDENING=1
export WEBPULSE_SERVE_STOREFRONT=0
export WEBPULSE_SECURE_COOKIE=false
export WEBPULSE_ALLOWED_ORIGINS='http://localhost:5173'
export WEBPULSE_ADMIN_ORIGIN='http://127.0.0.1:8000'
read -rsp 'Development Turnstile site key: ' WEBPULSE_TURNSTILE_SITE_KEY; echo
export WEBPULSE_TURNSTILE_SITE_KEY
read -rsp 'Development Turnstile secret: ' WEBPULSE_TURNSTILE_SECRET; echo
export WEBPULSE_TURNSTILE_SECRET
python -m alembic upgrade head
python -m app.modules.products.provision_catalog
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Run `npm run dev` from the root in a separate terminal. Visit `http://localhost:5173` and `http://127.0.0.1:8000/admin`. The local environment overrides protect Neon and B2 from test writes; real Gmail messages are sent and count toward the provider quota. If provisioning rejects an edited demo identity, use a fresh test database, not the production database.

Verify registration OTP, wrong OTP rejection, login OTP, password reset, admin TOTP, logout, saved products, bag and account continuity. OTP sending is rate limited; avoid repeatedly requesting codes. Enable optimization, let healthy measurements accumulate, open a product with a video and confirm one muted preview. Under throttling, confirm manual play and no repeated automatic opening. Open the intelligence workspace and observe genuine measurements, then return to the product. Verify narrow screen layout. Test offline shell reload using a production preview rather than Vite dev mode; see `docs/TESTING.md`.

## Automated checks

Run from the root with locked npm dependencies installed:

```bash
npm test
VITE_SAME_ORIGIN=1 npm run build
(cd backend && WEBPULSE_DATABASE_URL='sqlite:///:memory:' WEBPULSE_MEDIA_STORAGE=local python -m pytest -q)
```

With local servers stopped, activate the backend virtual environment and run:

```bash
WEBPULSE_TEST_ACCOUNT_CONTINUITY=1 WEBPULSE_TEST_DETAIL_STABILITY=1 WEBPULSE_TEST_SAVED=1 WEBPULSE_TEST_BAG_READINESS=1 WEBPULSE_TEST_VIDEO=1 python tests/browser_storefront_e2e.py
```

The automated browser runner uses disposable SQLite and demo authentication, not live OTP delivery. Provider calls in backend tests are mocked. Manual hardened browser acceptance is separate. Install Playwright and Chromium as described in `docs/TESTING.md`.

## Release gates

- Review `git status --short`, `git diff --cached --check`, `git diff --cached --name-only` and secret scanner results. Never commit private credentials or database/media backups. Ignore rules do not remove already tracked files.
- Preserve source, demo media, licenses, test scripts, real benchmark evidence and development history. Follow the hackathon's disclosure requirements.
- Confirm rotated Gmail credentials work and remain valid throughout the demo; external OAuth Testing refresh tokens normally expire after seven days.
- Back up Neon, configure all production environment variables, then commit and deploy deliberately. Verify actual live registration, Turnstile, admin MFA, images, video, synchronization and health endpoints. Do not run destructive tests on production.
- Present historical controlled benchmark results with scenario, baseline, repeat count and limitations. Do not claim they measure the latest hosted release.

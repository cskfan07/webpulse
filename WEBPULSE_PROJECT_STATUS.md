# WebPulse project status

## Current milestone: Database & Backend Foundation

### Implemented in source
- React/Vite storefront and independent TypeScript SDK with continuous monitoring, heuristic prediction and intervention-only switch (unchanged in this patch).
- FastAPI, SQLAlchemy and Alembic with modular database models for categories, products, inventory, customers, carts, cart items, orders and order items.
- Initial migration seeds the four existing products, image paths and demo inventory (20 units each). Subsequent upgrades do not overwrite the data.
- Persistent product listing/search with original API response shape, plus product details and category listing. Database readiness endpoint; existing health and network probe remain database-independent.
- Foreign keys, nonnegative stock/price constraints, positive quantities and per-customer unique order idempotency keys at schema level. Full transaction logic and authentication are not implemented yet.
- Local SQLite default; PostgreSQL URL configuration with psycopg driver.

### Verification
- Backend: 15 tests passed on isolated SQLite databases, including all 6 original API regression tests, migrations and persistence/constraint tests.
- PostgreSQL dialect migration SQL generated successfully; no live PostgreSQL server or driver installed in build environment. Live PostgreSQL migration/connection remains pending.
- SDK: TypeScript build and all 6 Node regression tests passed again after this patch.
- Frontend source unchanged. Original full React/Vite dependency build and browser acceptance remain unverified in build environment (npm registry DNS and Chromium navigation restrictions).
- Patch constructed from original foundation archive; remote GitHub fetch unavailable in build environment. User reports commit 1354174 and clean develop branch; local git apply --check required before applying.

### Pending
- Local dependency installation, migration, browser test and live PostgreSQL verification.
- Storefront design system, extended catalog, account/authentication APIs, cart and checkout business logic, order transactions, admin.
- Full network signal processing and calibrated forecasting; request scheduling, caching, prefetch, offline persistence and synchronization.
- Control center, benchmarks, security hardening and deployment.

### Decisions and limits
- Default: Shadow Mode. Monitoring continues in either switch state while application is running.
- SQLite is for convenient local development; configure PostgreSQL explicitly for deployment. Search currently filters the small active catalog in Python; database-side pagination/search is deferred.
- Customer and order tables do not provide working account/order APIs or complete idempotency processing by themselves. Inventory quantities are demo data; no real purchases.
- Initial probe measures endpoint response time, not physical network RTT. Risk score is heuristic and unvalidated; no performance gains claimed.
- Next: Storefront & Design System after local patch verification.

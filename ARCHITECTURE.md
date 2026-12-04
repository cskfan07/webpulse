# Architecture

- `frontend`: React storefront, feature components, data services, engine hook. It consumes the SDK but does not implement the risk algorithm.
- `packages/webpulse-core`: framework-independent TypeScript. `NetworkMonitor` emits samples, `predictNetwork` evaluates them, `planResources` proposes image quality, `OptimizationController` gates the proposal, `WebPulse` publishes snapshots.
- `backend`: FastAPI, product router → service → SQLAlchemy repository → database; separate network probe router. Media files have two WebP resolutions. Alembic manages the database schema; SQLite is the local default and PostgreSQL is configurable. Customer, cart and order schemas are foundation only, not implemented workflows. Database health is separate from the low-overhead network probe.

## Flow

`NetworkMonitor → PredictionEngine → ResourcePlanner → OptimizationController → React image policy`

Monitoring begins on application mount and ends on application teardown, not on optimization toggle. Both modes incur monitoring overhead. Background tabs may be throttled and closed browsers cannot monitor. Window is bounded to 60 samples. The initial trend score is heuristic, not a calibrated probability or a forecast of abrupt disconnection. A server outage and a degraded network may produce the same probe failure. No active throughput test yet.

Switch OFF: standard high-quality policy. Switch ON: latest proposal applied through React. Previously downloaded bytes are not reversed. Image switches can trigger additional downloads. Standard high quality is the baseline, with lazy loading still enabled.

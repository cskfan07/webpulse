# Architecture

WebPulse is a framework-independent browser network intelligence SDK; PulseStore is the React demonstration application.

```mermaid
flowchart TD
    Browser[PulseStore React storefront] --> SDK[WebPulse SDK]
    SDK --> Monitor[Active probes and passive resource observations]
    Monitor --> Forecast[Trend estimation and 5/10/15-second forecasts]
    Forecast --> Policy[Resource and synchronization policies]
    Policy --> Gate{Optimization enabled?}
    Gate -->|Yes| Adapt[Adaptive requests, media, cache and synchronization]
    Gate -->|No| Shadow[Standard delivery with shadow observations]
    SDK --> Dashboard[Intelligence workspace]
    Browser --> API[FastAPI same-origin API]
    Adapt --> API
    Shadow --> API
    API --> DB[(Neon PostgreSQL or local SQLite)]
    API --> Media[Local media or private Backblaze B2]
    API --> Security[Gmail Send API and Turnstile]
```

## Boundaries

- `packages/webpulse-core`: network monitoring, statistical trend forecasts, bounded public prefetch, scheduling, compression and synchronization policies. Monitoring continues in both modes.
- `frontend`: React and TypeScript storefront, gallery, account and shopping workflows, service worker shell, bounded IndexedDB stores, intelligence workspace and adaptive segmented video player.
- `backend`: FastAPI routers, service and repository layers, SQLAlchemy models, Alembic migrations and separate server-rendered operator administration. PostgreSQL is used in deployment; SQLite supports local development and isolated tests.
- Public media uses stable same-origin `/media/` URLs. FFmpeg produces aligned high/low video fragments; private B2 credentials stay on the server. Public catalog reads and media are eligible for bounded caching; private responses and credentials are excluded.
- Hardened customer sessions require password and email OTP verification; the separate operator uses password and TOTP. Mutation requests require trusted origins and server-side ownership checks. Offline saved-product and bag intents replay after authenticated version checks; private profile/address drafts remain in tab memory. Checkout requires connectivity.
- Render runs the built React shell and FastAPI in a single Docker service with HTTPS. The local network simulation laboratory is not exposed in production.

## Measurement limits

Probes measure the application path, including server and storage delays. Trend forecasts are heuristic rather than calibrated probabilities. Sudden outages may be unpredictable. Shadow mode observes without adaptive interventions; both modes have monitoring overhead. Browser visibility, caching, media codecs and external services affect results. Earlier controlled benchmarks do not measure the latest deployment or new autoplay policy. See [test procedures](docs/TESTING.md) and [release verification](docs/RELEASE_VERIFICATION.md).

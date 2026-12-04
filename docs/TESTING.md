# Test guide

## Automated

SDK: `npm test` (or use global `tsc -p packages/webpulse-core/tsconfig.json` and `node --test packages/webpulse-core/tests/*.test.mjs`). Backend: `cd backend && python -m pytest -q`.

## Manual storefront acceptance

1. Start both servers using README. Open storefront and verify four products.
2. Check that monitoring starts with optimization OFF; wait for the window sample count to increase.
3. In DevTools request blocking, block `*/api/network/ping` only, keeping catalog and images available. Wait for the next probe. Proposed low quality, effective high quality should be visible.
4. Toggle ON. Effective quality becomes low without resetting history. Inspect image request URLs in Network tab.
5. Toggle OFF. Effective quality becomes high; subsequent probes continue. Unblock ping. Wait for recovery samples; the bounded heuristic may need several samples to return to healthy.
6. Search for `laptop`, then clear search. Verify catalog still functions in both switch states.

These are functional checks, not controlled benchmarks. Browser caching can change transferred bytes. A genuine comparison must control cache state and network traces.

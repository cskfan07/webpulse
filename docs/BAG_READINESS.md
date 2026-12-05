
## Authenticated bag readiness

- After verified sign-in, read the customer-bound cart once in either optimization mode, without visiting Bag. The private snapshot stays in tab memory; only existing quantity intents persist. Concurrent reads share one request with an eight-second deadline. An unavailable connection does not invent an empty cart.
- With optimization OFF, offline editing is blocked with a concise reconnect hint. With ON, edits require an initialized base and available draft storage. Frozen, conflicting or expired drafts retain existing review controls; checkout still requires verified connectivity and no unresolved draft.
- Product detail shows compact sync text for queued edits; the Bag route keeps recovery controls. A failed initial read can retry on reconnect or an explicit online add/refresh.
- Regression: from root, with existing servers stopped and backend venv active, run `WEBPULSE_TEST_BAG_READINESS=1 python tests/browser_storefront_e2e.py`. It checks initial authenticated GET, no prior bag visit, OFF hint, ON offline intent without a server write, and reconnect replay.
- This adds a small private cart read in both modes; earlier benchmark results do not measure this changed authenticated flow.

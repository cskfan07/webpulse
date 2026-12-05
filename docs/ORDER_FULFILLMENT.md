
## Order fulfillment and cash on delivery

New checkout requests explicitly choose `cod`. The order, immutable price/address snapshot, stock decrement and cart clearing commit together. Duplicate checkout keys retain their original request fingerprint; legacy matching replays remain supported. Old clients must refresh before creating a new order. Existing demo orders remain read-only with no payment applicable; the migration does not reclassify them or invent timestamps.

Admin `/admin/orders` offers status filtering, paginated newest-first orders, aggregate counts, customer/contact/address details and line totals. The product catalog displays a new-order count on refresh. Existing admin authentication, same-origin POST validation, escaping and no-store headers apply. Customer history refreshes on navigation/reconnection or the Refresh orders button.

- Confirmed → Processing → Packed → Shipped → Delivered.
- Before shipment, cancellation requires a reason and restores stock once in the same transaction. Shipped, delivered and legacy orders cannot be cancelled here.
- Cash is pending until an authorized operator separately confirms collection after delivery. There is no payment gateway, carrier integration, real shipment or cash collection arrangement. This is a demonstration storefront.
- Version checks reject stale, repeated and invalid actions. Checkout remains online-only and is not part of offline action replay.
- Admin counts are refreshed with the page; no real-time push, email notifications, return processing or immutable status audit timeline are included.

New migration: `order_fulfillment`, following `authentication_hardening`. Test on isolated SQLite first. Never downgrade the new migration after COD orders exist; use a verified backup/recovery procedure instead. Do not point local testing at Neon. For hardened browser testing use the separate local database and development Turnstile configuration described in `docs/RELEASE_VERIFICATION.md`.

Regression coverage: explicit payment selection, customer ownership, admin authorization/origin, fulfillment transitions, payment collection, cancellation inventory restoration, duplicate requests, legacy checkout replay and migration preservation. Run `python -m pytest tests/test_order_fulfillment.py tests/test_shopping.py tests/test_security_integration.py tests/test_database.py -q` from backend. The browser checkout runner now selects Place COD order and checks pending cash status. Browser and PostgreSQL concurrency acceptance remain separate release gates.

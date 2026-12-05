# Authentication hardening

The production authentication path (also required when using PostgreSQL) now requires a verified email and a one-time email code before issuing a customer session. Registration creates the account only after email verification. Login requires password and email code. Existing accounts retain their IDs, data and password hashes; old sessions cannot pass the OTP gate. Password reset uses an email code and revokes sessions. The separate operator account requires a password and TOTP. The public network engine, media cache, benchmarks and offline synchronization policy are unchanged.

## Configuration before redeploying

Do not deploy this update until real credentials are configured. The production launcher validates the required settings before migration. Use Gmail Send API over HTTPS (OAuth sender authorization with gmail.send scope) and a real Cloudflare Turnstile Managed widget with the Render hostname authorized. Use a separate real development widget if local hardened browser testing is required; production uses the actual request Origin hostname for validation. Never share credentials, commit `.env`, or use live customer data for automated tests.

- `WEBPULSE_GMAIL_CLIENT_ID`: OAuth desktop client ID.
- `WEBPULSE_GMAIL_CLIENT_SECRET`: OAuth desktop client secret.
- `WEBPULSE_GMAIL_REFRESH_TOKEN`: sender-authorized offline refresh token. External OAuth Testing tokens with gmail.send scope normally expire after seven days; reauthorize and update the secret before expiry. For long-term use review Google OAuth publishing and verification requirements.
- `WEBPULSE_GMAIL_SENDER_EMAIL`: the Gmail account that authorized the refresh token; confirm actual delivery before rollout.
- `WEBPULSE_TURNSTILE_SITE_KEY`: public widget key.
- `WEBPULSE_TURNSTILE_SECRET`: server-only widget secret.
- `WEBPULSE_OTP_SECRET`: generate with `python -c "import secrets; print(secrets.token_hex(32))"`.
- `WEBPULSE_ADMIN_TOTP_SECRET`: generate with `python -c "import base64,secrets; print(base64.b32encode(secrets.token_bytes(20)).decode())"`. Add the same secret manually in your authenticator app (time-based, six digits, 30 seconds, SHA-1). Store a secure offline backup; losing it requires operator-managed environment rotation.

Set these in Render and optionally the local ignored `.env`. The existing production launcher enables hardened authentication automatically. For an isolated SQLite development DB the original auth mode remains the default so deterministic offline benchmarks and tests continue working; `WEBPULSE_AUTH_HARDENING=1` enables the new flow. Do not point an old version of the app at the shared live database after migration.

## Behaviour and checks

OTP expires after 300 seconds, five incorrect guesses exhaust a challenge, and success consumes it. Database counters use fixed time windows, including one email per address per minute, five per hour and 100 globally per day. A new code requires restarting the form; wait for the rate limit. Customer IP/email limits and admin IP/global limits supplement Turnstile. Authenticator codes are single-use within a valid time step. Security event logs use event names rather than passwords, OTPs or email addresses. Security configuration and private API responses are no-store. CSP permits the Turnstile script and frames while blocking arbitrary third-party scripts. The login page uses external security services only while online; already authenticated offline workflows still use the existing recovery policy.

After configuring secrets, run Alembic on an isolated test database first. Test registration, wrong/expired/reused code, login, password reset, other-session revocation, admin TOTP, and offline recovery after verified login. Then deploy using the production launcher. All old sessions require fresh login; an existing account with an inaccessible email cannot verify and needs operator-assisted recovery. Do not downgrade or remove columns on the shared live database.

Provider calls are mocked in backend tests. Live delivery, Turnstile rendering, PostgreSQL concurrency, Render proxy IP attribution and end-to-end production smoke tests must be verified separately. Fixed-window rate limiting does not eliminate distributed abuse; email OTP is not phishing-resistant MFA. The event log is not a durable tamper-resistant audit system. Password reset uses a generic initial response for unknown emails but timing/limit differences may still disclose account existence. No independent penetration test or compliance claim is made.

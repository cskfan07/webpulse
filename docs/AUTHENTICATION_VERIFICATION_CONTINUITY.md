## Authentication verification continuity

- Keep the anonymous authentication form mounted during background session checks so returning from an OTP email tab does not discard a pending challenge.
- The OTP remains server-verified; no password, code, or challenge is written to browser persistent storage. A reload or leaving the account page still clears the form.
- Added a browser regression check with mocked delivery and bot verification. Live browser acceptance still required.

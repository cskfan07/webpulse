## Admin media processing safeguards

- One media mutation/encode at a time per backend process. The lock is released in `finally`, including validation and encoder failures. This is not a distributed job queue.
- The upload form displays a processing message and prevents repeated submission in the same page; the fixed script is authorized by its exact SHA-256 CSP hash. Native POST remains supported without JavaScript.
- Product edit pages opened while the encoder is busy show a refresh link and disable video mutation buttons. A concurrent submission still receives HTTP 409 with a link back to the gallery. Rejected files are not queued or automatically retried.
- Stale inventory versions and full append galleries are rejected before encoding; final transactional version validation and admin reauthorization remain mandatory.
- Manual verification: upload a supported clip, check the processing message and disabled buttons, open another product edit page during processing, refresh after the first response, and verify the encoded clip in the gallery. Try an invalid clip and confirm another valid upload can proceed.
- Production multi-worker deployments need a shared encoder scheduler/lock if global serialization is required. No database migration.

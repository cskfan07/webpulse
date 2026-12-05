## Persistent cloud media storage

Backblaze B2 S3-compatible storage is opt-in. Existing `/media/...` URLs, high/low representations, video/audio encoding, segment manifests, and database schema are unchanged. The private bucket is accessed server-side via `boto3`; no application keys or presigned URLs are sent to the browser. The proxy serves only recognized public media key patterns, not arbitrary bucket objects. GET/HEAD return whole bounded assets (up to 1 MiB); Range requests in B2 mode receive the complete object. Local mode retains StaticFiles behavior. Public media is not confidential, including previously published objects no longer referenced by products.

### Configuration

Keep `WEBPULSE_MEDIA_STORAGE=local` (default) until existing media is migrated. Add the following to the ignored backend `.env` file or hosting environment, replacing placeholders with actual settings:

```dotenv
WEBPULSE_MEDIA_STORAGE='local'
WEBPULSE_B2_BUCKET='your-bucket'
WEBPULSE_B2_ENDPOINT='https://s3.eu-central-003.backblazeb2.com'
WEBPULSE_B2_KEY_ID='your-scoped-key-id'
WEBPULSE_B2_APPLICATION_KEY='your-scoped-key-secret'
```

Use a private bucket and bucket-scoped read/write application key. Do not commit credentials. Install updated requirements. Stop backend and other media writers while migrating, load the environment including the migrated Neon URL, and run from `backend/`:

```bash
python -m app.core.transfer_media
python -m app.core.transfer_media --apply
```

The dry run verifies supported local filenames, sizes, database media references and bucket access without writing. Apply reads existing objects before writing, refuses differing existing bytes, uploads missing objects, and compares downloaded bytes with local files. It is resumable; a failed run may leave a partial upload, but never deletes files or changes database references. Run `--verify` for a read-only check of all local assets. All commands assume no concurrent media writers. Use the actual local media directory, including untracked operator uploads, not the Git archive. Back up the directory before migration. After successful verification, set `WEBPULSE_MEDIA_STORAGE='b2'` and restart. Check catalog, admin gallery, both video qualities and new uploads. Local copies are not updated by new cloud uploads; switching back to local mode after cloud writes may result in missing media.

### Publication and limitations

Admin image variants and encoded video fragments are uploaded before database commit. A provider failure returns 503 and the database update rolls back. Objects successfully uploaded before a failure, replacements or removals are retained; no automatic garbage collection is performed. An ambiguous commit must not cause deletion of referenced assets. FFmpeg still needs temporary disk and CPU. Cloud reads add an upstream network hop and are buffered per object before sending; browser cancellation need not cancel an already-started upstream fetch. Existing benchmark results are local-storage results, not cloud performance evidence. Provider quotas, costs and availability must be checked separately. Backend unit tests and managed browser/benchmark backend processes force local media mode by default. Do not run external/manual destructive tests against production data.

Verification in author environment: simulated S3 tests cover read/HEAD, path allowlist, size bounds, exact migration bytes, resumability, conflicts, image publication, video publication and rollback. Live B2 credentials and the local operator-uploaded files are not available here. Live migration and browser playback remain user-side acceptance steps. Render deployment is a separate pending task.

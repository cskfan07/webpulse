"""Single-origin deployment entry point. Fail closed rather than using SQLite."""
import os
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit


def configure():
    from sqlalchemy.engine import make_url
    required = ('WEBPULSE_DATABASE_URL', 'WEBPULSE_ADMIN_PASSWORD_HASH', 'WEBPULSE_B2_BUCKET',
                'WEBPULSE_B2_ENDPOINT', 'WEBPULSE_B2_KEY_ID', 'WEBPULSE_B2_APPLICATION_KEY')
    missing = [name for name in required if not os.getenv(name, '').strip()]
    if missing:
        raise SystemExit('Missing configuration: ' + ', '.join(missing))
    try:
        db = make_url(os.environ['WEBPULSE_DATABASE_URL'].strip())
        if db.get_backend_name() not in ('postgresql', 'postgres') or not db.host:
            raise ValueError()
    except Exception:
        raise SystemExit('Deployment requires a PostgreSQL database URL.') from None
    if not re.fullmatch(r'scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}', os.environ['WEBPULSE_ADMIN_PASSWORD_HASH']):
        raise SystemExit('Invalid admin password hash format.')
    origin = (os.getenv('WEBPULSE_PUBLIC_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL', '')).strip().rstrip('/')
    try:
        parts = urlsplit(origin)
        if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or parts.path or parts.query or parts.fragment:
            raise ValueError()
        if parts.port not in (None, 443):
            raise ValueError()
    except ValueError:
        raise SystemExit('Configure an HTTPS public origin without a path.') from None
    os.environ.update(WEBPULSE_ALLOWED_ORIGINS=origin, WEBPULSE_ADMIN_ORIGIN=origin,
                      WEBPULSE_SECURE_COOKIE='true', WEBPULSE_MEDIA_STORAGE='b2', WEBPULSE_SERVE_STOREFRONT='1')
    from app.modules.accounts.hardening import validate_config
    from fastapi import HTTPException
    try:
        validate_config()
    except HTTPException as exc:
        raise SystemExit(f"Authentication configuration: {exc.detail}") from None
    from app.core.media_storage import cloud_storage, StorageUnavailable
    try:
        cloud_storage()
    except StorageUnavailable:
        raise SystemExit('Invalid B2 storage configuration.') from None
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'):
        raise SystemExit('FFmpeg and FFprobe are required.')


def main():
    configure()
    subprocess.run([sys.executable, '-m', 'alembic', 'upgrade', 'head'], check=True)
    os.execv(sys.executable, [sys.executable, '-m', 'uvicorn', 'app.main:app', '--host', '0.0.0.0', '--port', os.getenv('PORT', '10000'), '--workers', '1'])


if __name__ == '__main__':
    main()

"""Opt-in production shell; the API-only development server remains unchanged."""
import os
from pathlib import Path
from starlette.staticfiles import StaticFiles


class StorefrontFiles(StaticFiles):
    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if path in ('.', '', 'index.html', 'webpulse-sw.js'):
            response.headers['Cache-Control'] = 'no-cache'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        return response


def mount_storefront(app, directory=None):
    if os.getenv('WEBPULSE_SERVE_STOREFRONT') != '1':
        return
    root = Path(directory) if directory is not None else Path(__file__).resolve().parents[3] / 'frontend' / 'dist'
    if not all((root / name).is_file() for name in ('index.html', 'webpulse-sw.js')):
        raise RuntimeError('Build the production storefront before serving it.')
    app.mount('/', StorefrontFiles(directory=root, html=True), name='storefront')

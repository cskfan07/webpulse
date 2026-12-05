from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from app.core.storefront import mount_storefront
from app import deploy


def test_storefront_preserves_routes(tmp_path, monkeypatch):
    monkeypatch.setenv('WEBPULSE_SERVE_STOREFRONT', '1')
    (tmp_path / 'index.html').write_text('<h1>PulseStore</h1>')
    (tmp_path / 'webpulse-sw.js').write_text('// shell')
    app = FastAPI()
    @app.get('/api/products')
    def products():
        return ['product']
    mount_storefront(app, tmp_path)
    client = TestClient(app)
    assert 'PulseStore' in client.get('/').text
    assert client.get('/').headers['cache-control'] == 'no-cache'
    assert client.get('/webpulse-sw.js').headers['cache-control'] == 'no-cache'
    assert client.get('/api/products').json() == ['product']
    assert client.get('/api/unknown').status_code == 404


def test_storefront_disabled_by_default(tmp_path, monkeypatch):
    monkeypatch.delenv('WEBPULSE_SERVE_STOREFRONT', raising=False)
    app = FastAPI()
    mount_storefront(app, tmp_path)
    assert TestClient(app).get('/').status_code == 404


def test_deploy_configuration(monkeypatch):
    from app.core import media_storage
    monkeypatch.setattr(media_storage, 'cloud_storage', lambda: object())
    monkeypatch.setattr(deploy.shutil, 'which', lambda name: name)
    values = dict(WEBPULSE_DATABASE_URL='postgresql://user:password@db.example/db',
        WEBPULSE_ADMIN_PASSWORD_HASH='scrypt$'+'a'*32+'$'+'b'*128,
        WEBPULSE_B2_BUCKET='bucket', WEBPULSE_B2_ENDPOINT='https://s3.eu-central-003.backblazeb2.com',
        WEBPULSE_B2_KEY_ID='id', WEBPULSE_B2_APPLICATION_KEY='key', RENDER_EXTERNAL_URL='https://demo.onrender.com')
    for key, value in values.items(): monkeypatch.setenv(key, value)
    monkeypatch.delenv('WEBPULSE_PUBLIC_ORIGIN', raising=False)
    for key in ('WEBPULSE_ALLOWED_ORIGINS','WEBPULSE_ADMIN_ORIGIN','WEBPULSE_SECURE_COOKIE','WEBPULSE_SERVE_STOREFRONT'):
        monkeypatch.setenv(key, '')
        monkeypatch.delenv(key, raising=False)
    from app.modules.accounts import hardening
    monkeypatch.setattr(hardening, 'validate_config', lambda: None)
    deploy.configure()
    import os
    assert os.environ['WEBPULSE_ADMIN_ORIGIN'] == os.environ['WEBPULSE_ALLOWED_ORIGINS'] == values['RENDER_EXTERNAL_URL']
    assert os.environ['WEBPULSE_SECURE_COOKIE'] == 'true'
    assert os.environ['WEBPULSE_MEDIA_STORAGE'] == 'b2'
    monkeypatch.setenv('WEBPULSE_DATABASE_URL', 'sqlite:///wrong.sqlite3')
    with pytest.raises(SystemExit, match='PostgreSQL'): deploy.configure()
    monkeypatch.setenv('WEBPULSE_DATABASE_URL', values['WEBPULSE_DATABASE_URL'])
    monkeypatch.setenv('WEBPULSE_PUBLIC_ORIGIN', 'http://insecure.example')
    with pytest.raises(SystemExit, match='HTTPS'): deploy.configure()

"""Cross-module privacy and session regressions on the isolated test database."""
from fastapi.testclient import TestClient
from app.main import app
from app.modules.accounts.security import COOKIE_NAME
from test_shopping import HEADERS, customer, sign_up, put, checkout_data


def test_private_errors_and_successes_are_not_cacheable(customer):
    client, address = customer
    assert put(client, 1, 0).status_code == 200
    for path in ('/api/account/me', '/api/account/addresses', '/api/cart', '/api/orders'):
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers['cache-control'] == 'no-store'
    assert client.post('/api/orders', headers=HEADERS, json=checkout_data(client, address)).status_code == 200
    with TestClient(app) as anonymous:
        for path in ('/api/account/me', '/api/account/addresses', '/api/cart', '/api/orders'):
            response = anonymous.get(path)
            assert response.status_code == 401
            assert response.headers['cache-control'] == 'no-store'
    invalid = client.patch('/api/account/me', headers=HEADERS, json={'display_name': ' ' * 130, 'password': 'sensitive-example'})
    assert invalid.status_code == 422
    assert 'sensitive-example' not in invalid.text
    assert invalid.headers['cache-control'] == 'no-store'


def test_order_isolation_and_revoked_session_across_modules(customer):
    client, address = customer
    assert put(client, 1, 0).status_code == 200
    order = client.post('/api/orders', headers=HEADERS, json=checkout_data(client, address)).json()
    token = client.cookies.get(COOKIE_NAME)
    with TestClient(app) as other:
        sign_up(other, 'security-other@example.test')
        assert other.get('/api/orders').json() == []
        assert other.get('/api/cart').json()['items'] == []
        assert other.delete(f'/api/account/addresses/{address}', headers=HEADERS).status_code == 404
        assert client.get('/api/orders').json() == [order]
    assert client.post('/api/account/logout', headers=HEADERS).status_code == 204
    with TestClient(app) as replay:
        replay.cookies.set(COOKIE_NAME, token)
        for path in ('/api/account/me', '/api/account/addresses', '/api/cart', '/api/orders'):
            assert replay.get(path).status_code == 401
        assert put(replay, 1, 0).status_code == 401


def test_secure_cookie_and_untrusted_cross_origin(monkeypatch, customer):
    client, _ = customer
    monkeypatch.setenv('WEBPULSE_SECURE_COOKIE', 'true')
    response = client.post('/api/account/login', headers=HEADERS, json={'email':'shop@example.com','password':'demo-password-strong'})
    assert response.status_code == 200
    cookie = response.headers['set-cookie'].lower()
    assert all(flag in cookie for flag in ('secure', 'httponly', 'samesite=strict', 'path=/api'))
    preflight = client.options('/api/cart/items', headers={
        'Origin':'https://untrusted.example', 'Access-Control-Request-Method':'PUT',
        'Access-Control-Request-Headers':'content-type,x-webpulse-action',
    })
    assert preflight.status_code == 400
    assert 'access-control-allow-origin' not in preflight.headers

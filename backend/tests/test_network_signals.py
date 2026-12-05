from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_bandwidth_probe_has_fixed_uncached_payload():
    response = client.get('/api/network/bandwidth?size=100000000')
    assert response.status_code == 200
    assert len(response.content) == 4 * 1024
    assert response.headers['content-length'] == str(4 * 1024)
    assert response.headers['cache-control'] == 'no-store, no-transform'
    assert response.headers['content-type'] == 'application/octet-stream'


def test_public_resources_expose_timing_only_to_configured_origins():
    trusted = 'http://localhost:5173'
    for path in ('/api/products', '/api/categories', '/media/laptop-high.webp'):
        response = client.get(path, headers={'Origin': trusted})
        assert response.status_code == 200
        assert response.headers['timing-allow-origin'] == trusted
        assert 'origin' in response.headers['vary'].lower()
        assert 'timing-allow-origin' not in client.get(path, headers={'Origin':'https://untrusted.example'}).headers
    assert trusted in client.get('/media/laptop-high.webp').headers['timing-allow-origin']


def test_private_and_probe_routes_do_not_expose_resource_timing():
    for path in ('/api/account/me', '/api/cart', '/api/orders', '/api/network/ping', '/api/network/bandwidth'):
        assert 'timing-allow-origin' not in client.get(path, headers={'Origin':'http://localhost:5173'}).headers

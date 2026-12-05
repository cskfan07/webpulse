import gzip
import json
from fastapi.testclient import TestClient
from app.main import app
from app.modules.products.compression import accepts_gzip, public_json, MAX_COMPRESSION_BYTES
from starlette.requests import Request

client = TestClient(app)
ORIGIN = 'http://localhost:5173'


def test_public_catalog_gzip_body_matches_baseline_and_accounting():
    baseline = client.get('/api/products', headers={'Accept-Encoding': 'gzip'})
    assert 'content-encoding' not in baseline.headers
    with client.stream('GET', '/api/products?wp_encoding=gzip', headers={'Accept-Encoding': 'gzip', 'Origin': ORIGIN}) as response:
        raw_gzip = b''.join(response.iter_raw())
        assert response.headers['content-encoding'] == 'gzip'
        assert int(response.headers['x-webpulse-encoded-bytes']) == len(raw_gzip) == int(response.headers['content-length'])
        assert int(response.headers['x-webpulse-raw-bytes']) == len(baseline.content)
        assert gzip.decompress(raw_gzip) == baseline.content
        assert len(raw_gzip) < len(baseline.content)
        assert float(response.headers['x-webpulse-compression-ms']) >= 0
        assert response.headers['access-control-allow-origin'] == ORIGIN
        assert 'x-webpulse-encoded-bytes' in response.headers['access-control-expose-headers'].lower()
        assert 'accept-encoding' in response.headers['vary'].lower()


def test_details_compression_preserves_public_schema_and_search():
    baseline = client.get('/api/products/laptop')
    compressed = client.get('/api/products/laptop?wp_encoding=gzip', headers={'Accept-Encoding': 'gzip'})
    assert compressed.headers['content-encoding'] == 'gzip'
    assert compressed.json() == baseline.json()
    assert client.get('/api/products?q=laptop&wp_encoding=gzip', headers={'Accept-Encoding': 'gzip'}).json() == client.get('/api/products?q=laptop').json()


def test_gzip_negotiation_and_tiny_payload_fallback():
    for encoding in ['identity', 'gzip;q=0, *;q=1', 'br', 'gzip;q=invalid', 'gzip;q=2']:
        response = client.get('/api/products?wp_encoding=gzip', headers={'Accept-Encoding': encoding})
        assert 'content-encoding' not in response.headers
        assert response.headers['x-webpulse-raw-bytes'] == response.headers['x-webpulse-encoded-bytes']
    assert accepts_gzip('br, GZIP;q=0.5')
    assert accepts_gzip('*;q=0.5')
    assert not accepts_gzip('')
    tiny = client.get('/api/products?q=no_such_product&wp_encoding=gzip', headers={'Accept-Encoding': 'gzip'})
    assert tiny.json() == [] and 'content-encoding' not in tiny.headers
    assert float(tiny.headers['x-webpulse-compression-ms']) == 0


def test_private_errors_and_probes_are_excluded():
    for path in ['/api/account/me', '/api/cart', '/api/orders', '/api/network/bandwidth', '/api/network/ping', '/api/products/missing']:
        result = client.get(path + '?wp_encoding=gzip', headers={'Accept-Encoding': 'gzip'})
        assert 'x-webpulse-raw-bytes' not in result.headers
        assert 'content-encoding' not in result.headers


def test_compression_cost_guard_and_unhelpful_payload():
    request = Request({'type': 'http', 'method': 'GET', 'path': '/api/products', 'query_string': b'wp_encoding=gzip', 'headers': [(b'accept-encoding', b'gzip')]})
    large = public_json(request, 'a' * MAX_COMPRESSION_BYTES)
    assert 'content-encoding' not in large.headers
    from unittest.mock import patch
    with patch('app.modules.products.compression.gzip.compress', return_value=b'x' * 1500):
        response = public_json(request, 'a' * 1000)
        assert 'content-encoding' not in response.headers
        assert json.loads(response.body) == 'a' * 1000

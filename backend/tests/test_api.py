from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_health():
    assert client.get("/health").json() == {"status": "ok"}

def test_ping_is_empty_and_not_cached():
    response = client.get("/api/network/ping")
    assert response.status_code == 204
    assert response.content == b""
    assert response.headers["cache-control"] == "no-store"

def test_catalog_and_search():
    assert len(client.get("/api/products").json()) == 4
    assert [p["id"] for p in client.get("/api/products?q=LAPTOP").json()] == ["laptop"]
    assert client.get("/api/products?q=missing").json() == []

def test_query_validation():
    assert client.get("/api/products", params={"q": "a" * 101}).status_code == 422

def test_media_variants_exist_and_low_is_smaller():
    for product in client.get("/api/products").json():
        high = client.get(product["high_image"])
        low = client.get(product["low_image"])
        assert high.status_code == low.status_code == 200
        assert low.headers["content-type"] == "image/webp"
        assert len(low.content) < len(high.content)

def test_cors_allows_local_frontend_only():
    assert client.get("/health", headers={"Origin": "http://localhost:5173"}).headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in client.get("/health", headers={"Origin": "https://untrusted.example"}).headers

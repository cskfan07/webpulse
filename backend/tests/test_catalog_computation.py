from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from app.database.session import engine_for
from app.modules.inventory.models import Inventory
from app.main import app

client = TestClient(app)


def test_server_filters_combine_and_price_boundary_is_inclusive():
    items = client.get('/api/products', params={'q': '  WIRELESS ', 'category': 'Audio', 'max_price': 3499, 'sort': 'price-low'}).json()
    assert [item['id'] for item in items] == ['headphones']
    assert client.get('/api/products', params={'q': 'wireless', 'max_price': 3498}).json() == []
    assert client.get('/api/products', params={'q': 'wireless', 'category': 'Laptops'}).json() == []


def test_server_sort_matches_stable_catalog_order():
    baseline = client.get('/api/products').json()
    for sort, key, reverse in [('price-low','price_inr',False),('price-high','price_inr',True),('name','name',False)]:
        actual = client.get('/api/products', params={'sort': sort}).json()
        expected = sorted(baseline, key=lambda item: item[key].lower() if key == 'name' else item[key], reverse=reverse)
        assert actual == expected


def test_server_stock_filter_uses_current_database(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        session.get(Inventory, 'laptop').stock = 0
        session.commit()
    assert client.get('/api/products', params={'category':'Laptops','in_stock_only':'true'}).json() == []
    assert client.get('/api/products', params={'category':'Laptops'}).json()[0]['in_stock'] is False


def test_server_query_validation_and_compression_compatibility():
    for params in [{'sort':'random'}, {'max_price':-1}, {'in_stock_only':'invalid'}, {'q':'x'*101}]:
        assert client.get('/api/products', params=params).status_code == 422
    params = {'sort':'price-high','max_price':60000,'in_stock_only':'true'}
    assert client.get('/api/products',params=params).json() == client.get('/api/products',params={**params,'wp_encoding':'gzip'},headers={'Accept-Encoding':'gzip'}).json()

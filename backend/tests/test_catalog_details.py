from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from app.database.session import engine_for
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord
from app.main import app

client = TestClient(app)


def test_stock_is_database_backed(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        session.get(Inventory, 'laptop').stock = 0
        session.delete(session.get(Inventory, 'monitor'))
        session.commit()
    products = {item['id']: item for item in client.get('/api/products').json()}
    assert products['laptop']['in_stock'] is False
    assert products['monitor']['in_stock'] is False
    assert products['keyboard']['in_stock'] is True
    assert client.get('/api/products/laptop').json()['in_stock'] is False


def test_details_have_specifications_and_real_media_sizes():
    for product in client.get('/api/products').json():
        details = client.get(f"/api/products/{product['id']}").json()
        assert details['specifications']
        assert [view['id'] for view in details['media']] == ['overview', 'detail']
        for view in details['media']:
            for quality in ('low', 'high'):
                variant = view[quality]
                response = client.get(variant['path'])
                assert response.status_code == 200
                assert len(response.content) == variant['bytes']
                assert response.headers['content-type'] == variant['mime_type']
                assert variant['width'] > 0 and variant['height'] > 0
            assert view['low']['bytes'] < view['high']['bytes']


def test_changed_primary_media_does_not_expose_stale_manifest(isolated_database):
    with Session(engine_for(isolated_database)) as session:
        session.get(ProductRecord, 'laptop').high_image = '/media/monitor-high.webp'
        session.commit()
    assert client.get('/api/products/laptop').json()['media'] == []
    assert client.get('/api/products/laptop').json()['preview_media'] is None


def test_listing_does_not_ship_detail_payload():
    product = client.get('/api/products').json()[0]
    assert 'media' not in product and 'specifications' not in product


def test_listing_preview_is_real_public_low_media():
    for item in client.get('/api/products').json():
        preview = item['preview_media']
        detail = client.get(f"/api/products/{item['id']}").json()
        assert preview == detail['media'][1]['low']
        assert preview['path'].startswith('/media/') and preview['path'].endswith('-low.webp')
        assert len(client.get(preview['path']).content) == preview['bytes']

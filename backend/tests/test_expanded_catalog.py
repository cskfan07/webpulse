from collections import Counter

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.session import engine_for
from app.main import app
from app.modules.categories.models import Category
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord
from app.modules.products.provision_catalog import CATALOG, provision_catalog

client = TestClient(app)


def test_provision_preserves_originals_and_is_insert_only(isolated_database):
    engine = engine_for(isolated_database)
    with Session(engine) as session, session.begin():
        session.get(Inventory, 'laptop').stock = 17
        session.get(ProductRecord, 'laptop').price_inr = 53000
        assert provision_catalog(session) == (28, 0)
        session.get(Inventory, 'orbit-pro').stock = 3
        session.get(ProductRecord, 'orbit-pro').price_inr = 40000
    with Session(engine) as session, session.begin():
        assert provision_catalog(session) == (0, 28)
        assert session.get(Inventory, 'laptop').stock == 17
        assert session.get(ProductRecord, 'laptop').price_inr == 53000
        assert session.get(Inventory, 'orbit-pro').stock == 3
        assert session.get(ProductRecord, 'orbit-pro').price_inr == 40000
        assert len(session.scalars(select(Inventory)).all()) == 32
    products = client.get('/api/products').json()
    assert [item['id'] for item in products[:4]] == ['laptop', 'headphones', 'monitor', 'keyboard']
    assert len(products) == 32
    assert len(client.get('/api/categories').json()) == 8
    assert set(Counter(p['category'] for p in products).values()) == {4}


def test_expanded_catalog_filtering_stock_and_gzip(isolated_database):
    with Session(engine_for(isolated_database)) as session, session.begin():
        provision_catalog(session)
    products = client.get('/api/products').json()
    for category in CATALOG['categories'].values():
        assert client.get('/api/products', params={'category':category}).json() == [p for p in products if p['category']==category]
    expected = sorted([p for p in products if p['in_stock'] and p['category']=='Smartphones' and p['price_inr']<=23000],key=lambda p:p['price_inr'])
    assert [p['id'] for p in expected]==['orbit-lite','orbit-plus']
    assert client.get('/api/products',params={'q':'orbit','category':'Smartphones','sort':'price-low','in_stock_only':True,'max_price':23000}).json()==expected
    assert client.get('/api/products',params={'sort':'price-high'}).json()==sorted(products,key=lambda p:p['price_inr'],reverse=True)
    raw=client.get('/api/products',headers={'Accept-Encoding':'identity'})
    gz=client.get('/api/products',params={'wp_encoding':'gzip'},headers={'Accept-Encoding':'gzip'})
    assert gz.json()==raw.json()
    assert gz.headers['content-encoding']=='gzip'
    assert int(gz.headers['x-webpulse-encoded-bytes']) < len(raw.content) < 256*1024


def test_all_expanded_media_and_specifications_match_manifest(isolated_database):
    with Session(engine_for(isolated_database)) as session, session.begin():
        provision_catalog(session)
    for item in CATALOG['products']:
        details=client.get('/api/products/'+item['id']).json()
        assert {s['label']:s['value'] for s in details['specifications']}==item['specifications']
        assert [v['id'] for v in details['media']]==['overview','detail']
        assert details['in_stock']==(item['stock']>0)
        for view in details['media']:
            assert view['low']['bytes'] < view['high']['bytes']
            assert view['low']['width'] < view['high']['width']
            for quality in ('high','low'):
                variant=view[quality]
                res=client.get(variant['path'])
                assert res.status_code==200 and len(res.content)==variant['bytes']
                assert res.headers['content-type'].startswith('image/webp')
                assert res.content[:4]==b'RIFF' and res.content[8:12]==b'WEBP'


def test_collision_rolls_back_whole_provisioning(isolated_database):
    engine=engine_for(isolated_database)
    with Session(engine) as session, session.begin():
        session.add(ProductRecord(id='summit-watch', name='Existing independent item',category_id='accessories',description='Keep this',price_inr=100,high_image='/other',low_image='/other',sort_order=20,is_active=True))
    with pytest.raises(ValueError, match='Product ID collision'):
        with Session(engine) as session, session.begin():
            provision_catalog(session)
    with Session(engine) as session:
        assert len(session.scalars(select(ProductRecord)).all())==5
        assert len(session.scalars(select(Category)).all())==4
        assert session.get(ProductRecord,'summit-watch').name=='Existing independent item'

from uuid import uuid4
from fastapi.testclient import TestClient
from app.main import app
from test_shopping import HEADERS, customer, sign_up, put


def draft(client, edits, version=0):
    return {'customer_id': client.get('/api/account/me').json()['id'], 'operation_id': str(uuid4()), 'version': version, 'edits': edits}


def recover(client, data):
    return client.post('/api/cart/recover', headers=HEADERS, json=data)


def test_recovery_atomic_and_idempotent(customer):
    client, _ = customer
    ids = [p['id'] for p in client.get('/api/products').json()]
    data = draft(client, [{'product_id':'laptop','quantity':2}, {'product_id':next(i for i in ids if i != 'laptop'),'quantity':1}])
    first = recover(client, data)
    assert first.status_code == 200, first.text
    assert first.headers['cache-control'] == 'no-store'
    assert first.json()['version'] == 1 and len(first.json()['items']) == 2
    assert recover(client, data).json() == first.json()
    changed = {**data, 'edits': [{'product_id':'laptop','quantity':1}]}
    assert recover(client, changed).status_code == 409
    assert put(client, 3, 1).status_code == 200
    assert recover(client, data).json()['version'] == 2
    assert next(i for i in client.get('/api/cart').json()['items'] if i['product_id']=='laptop')['quantity'] == 3


def test_recovery_conflict_does_not_overwrite(customer):
    client, _ = customer
    data = draft(client, [{'product_id':'laptop','quantity':3}])
    assert put(client, 1, 0).status_code == 200
    assert recover(client, data).status_code == 409
    assert client.get('/api/cart').json()['items'][0]['quantity'] == 1


def test_invalid_batch_rolls_back_all_edits(customer):
    client, _ = customer
    data = draft(client, [{'product_id':'laptop','quantity':1}, {'product_id':'missing','quantity':1}])
    assert recover(client, data).status_code == 409
    assert client.get('/api/cart').json() == {'version':0,'items':[],'total_inr':0}
    assert recover(client, {**data,'edits':[{'product_id':'laptop','quantity':1}]*2}).status_code == 422
    assert client.get('/api/cart').json()['items'] == []


def test_customer_isolation_and_origin(customer):
    client, _ = customer
    data = draft(client, [{'product_id':'laptop','quantity':1}])
    assert client.post('/api/cart/recover', json=data).status_code == 403
    with TestClient(app) as other:
        assert recover(other, data).status_code == 401
        sign_up(other, 'recovery-other@example.com')
        assert recover(other, data).status_code == 403
        assert other.get('/api/cart',params={'customer_id':data['customer_id']}).status_code == 403
        assert other.get('/api/cart').json()['items'] == []
    assert client.get('/api/cart').json()['items'] == []


def test_concurrent_replay_only_applies_once(customer):
    from concurrent.futures import ThreadPoolExecutor
    client, _ = customer
    data = draft(client, [{'product_id':'laptop','quantity':2}])
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: recover(client, data), range(2)))
    assert [r.status_code for r in responses] == [200, 200]
    assert client.get('/api/cart').json()['version'] == 1

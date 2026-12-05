from fastapi.testclient import TestClient
from app.main import app
from app.modules.accounts.rate_limit import _attempts
from test_accounts import HEADERS, register


def edit(client, id, version, *edits, headers=HEADERS):
    return client.put('/api/account/saved-products', headers=headers, json={'customer_id': id, 'version': version, 'edits': [{'product_id': product, 'saved': saved} for product, saved in edits]})


def test_saved_list_authorization_and_no_store():
    _attempts.clear()
    with TestClient(app) as a, TestClient(app) as b:
        assert a.get('/api/account/saved-products').status_code == 401
        aid = register(a).json()['id']
        bid = register(b, 'other@example.com').json()['id']
        assert edit(a, bid, 0, ('laptop', True)).status_code == 403
        assert edit(a, aid, 0, ('laptop', True), headers={}).status_code == 403
        r = edit(a, aid, 0, ('laptop', True))
        assert r.status_code == 200 and r.headers['cache-control'] == 'no-store'
        assert b.get('/api/account/saved-products').json()['product_ids'] == []
        assert b.get(f'/api/account/saved-products?expected_customer_id={aid}').status_code == 403
        assert b.get(f'/api/account/addresses?expected_customer_id={aid}').status_code == 403
        assert b.get(f'/api/orders?expected_customer_id={aid}').status_code == 403
        assert b.patch(f'/api/account/me?expected_customer_id={aid}', headers=HEADERS, json={'display_name':'X'}).status_code == 403


def test_replay_idempotence_and_conflict():
    _attempts.clear()
    with TestClient(app) as client:
        cid = register(client).json()['id']
        r = edit(client, cid, 0, ('laptop', True), ('monitor', True))
        assert r.json()['version'] == 1 and r.json()['product_ids'] == ['laptop', 'monitor']
        assert edit(client, cid, 0, ('laptop', True), ('monitor', True)).json() == r.json()
        assert edit(client, cid, 1, ('laptop', False)).json()['version'] == 2
        assert edit(client, cid, 0, ('laptop', True), ('monitor', True)).status_code == 409
        assert client.get('/api/account/saved-products').json()['product_ids'] == ['monitor']


def test_invalid_batch_atomicity_and_reconnect():
    _attempts.clear()
    with TestClient(app) as client:
        cid = register(client).json()['id']
        assert edit(client, cid, 0, ('laptop', True), ('not-found', True)).status_code == 409
        assert edit(client, cid, 0, ('laptop', True), ('laptop', False)).status_code == 422
        assert client.get('/api/account/saved-products').json()['version'] == 0
        assert client.post('/api/account/logout', headers=HEADERS).status_code == 204
        assert edit(client, cid, 0, ('laptop', True)).status_code == 401
        assert client.post('/api/account/login', headers=HEADERS, json={'email':'customer@example.com','password':'a-strong-test-password'}).status_code == 200
        assert edit(client, cid, 0, ('laptop', True)).json()['product_ids'] == ['laptop']

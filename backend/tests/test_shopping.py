from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from app.main import app
from app.database.session import database_url, engine_for
from app.modules.accounts.rate_limit import _attempts
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord
from app.modules.orders.models import Order
from sqlalchemy import select, func

HEADERS = {'Origin': 'http://localhost:5173', 'X-WebPulse-Action': 'account'}


def sign_up(client, email):
    assert client.post('/api/account/register', headers=HEADERS, json={
        'email': email, 'display_name': 'Test Customer', 'password': 'demo-password-strong'}).status_code == 201
    response = client.post('/api/account/addresses', headers=HEADERS, json={
        'recipient': 'Test', 'street': 'Demo street', 'city': 'Pune', 'postal_code': '411001'})
    assert response.status_code == 201
    return response.json()['id']


@pytest.fixture
def customer():
    _attempts.clear()
    with TestClient(app) as client:
        yield client, sign_up(client, 'shop@example.com')
    _attempts.clear()


def put(client, quantity, version, product='laptop'):
    return client.put('/api/cart/items', headers=HEADERS, json={
        'product_id': product, 'quantity': quantity, 'version': version})


def checkout_data(client, address):
    cart = client.get('/api/cart').json()
    return {'payment_method': 'cod', 'cart_version': cart['version'], 'expected_total_inr': cart['total_inr'],
            'address_id': address, 'idempotency_key': uuid4().hex}


def test_cart_updates_and_version(customer):
    client, _ = customer
    assert client.get('/api/cart').json() == {'version': 0, 'items': [], 'total_inr': 0}
    response = put(client, 1, 0)
    assert response.status_code == 200
    cart = response.json()
    assert cart['items'][0]['quantity'] == 1
    assert put(client, 2, 0).status_code == 409
    updated = put(client, 2, cart['version']).json()
    assert updated['total_inr'] == cart['total_inr'] * 2
    assert put(client, 0, updated['version']).json()['items'] == []
    assert client.get('/api/cart').headers['cache-control'] == 'no-store'


def test_checkout_idempotent_and_stock(customer):
    client, address = customer
    assert put(client, 1, 0).status_code == 200
    data = checkout_data(client, address)
    with Session(engine_for(database_url())) as db:
        initial_stock = db.get(Inventory, 'laptop').stock
    result = client.post('/api/orders', headers=HEADERS, json=data)
    assert result.status_code == 200, result.text
    order = result.json()
    assert order['status'] == 'confirmed'
    assert order['payment_method'] == 'cod' and order['payment_status'] == 'pending'
    assert order['delivery_address']['city'] == 'Pune'
    assert client.post('/api/orders', headers=HEADERS, json=data).json() == order
    assert client.post('/api/orders', headers=HEADERS, json={**data, 'expected_total_inr': 1}).status_code == 409
    assert client.get('/api/cart').json()['items'] == []
    assert client.get('/api/orders').json() == [order]
    with Session(engine_for(database_url())) as db:
        assert db.get(Inventory, 'laptop').stock == initial_stock - 1
        assert db.scalar(select(func.count(Order.id))) == 1


def test_price_and_stock_revalidation(customer):
    client, address = customer
    assert put(client, 1, 0).status_code == 200
    data = checkout_data(client, address)
    with Session(engine_for(database_url())) as db:
        db.get(ProductRecord, 'laptop').price_inr += 100
        db.commit()
    assert client.post('/api/orders', headers=HEADERS, json=data).status_code == 409
    data = checkout_data(client, address)
    with Session(engine_for(database_url())) as db:
        db.get(Inventory, 'laptop').stock = 0
        db.commit()
    assert client.post('/api/orders', headers=HEADERS, json=data).status_code == 409
    assert client.get('/api/orders').json() == []
    assert len(client.get('/api/cart').json()['items']) == 1


def test_isolation_and_origin(customer):
    client, address = customer
    assert put(client, 1, 0).status_code == 200
    with TestClient(app) as other:
        assert other.get('/api/cart').status_code == 401
        assert other.get('/api/orders').status_code == 401
        sign_up(other, 'other-shop@example.com')
        assert other.get('/api/cart').json()['items'] == []
        assert put(other, 1, 0).status_code == 200
        assert other.post('/api/orders', headers=HEADERS, json=checkout_data(other, address)).status_code == 404
        assert other.put('/api/cart/items', json={'product_id':'laptop','quantity':1,'version':1}).status_code == 403
    assert client.post('/api/orders', json=checkout_data(client, address)).status_code == 403
    assert client.get('/api/orders').json() == []


def test_concurrent_checkout_only_one_stock(customer):
    client, address = customer
    with Session(engine_for(database_url())) as db:
        db.get(Inventory, 'laptop').stock = 1
        db.commit()
    assert put(client, 1, 0).status_code == 200
    with TestClient(app) as other:
        address2 = sign_up(other, 'second-shop@example.com')
        assert put(other, 1, 0).status_code == 200
        data1, data2 = checkout_data(client, address), checkout_data(other, address2)
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(c.post, '/api/orders', headers=HEADERS, json=d) for c,d in [(client,data1),(other,data2)]]
            results = [f.result().status_code for f in futures]
        assert sorted(results) == [200, 409]
    with Session(engine_for(database_url())) as db:
        assert db.get(Inventory, 'laptop').stock == 0
        assert db.scalar(select(func.count(Order.id))) == 1


def test_quantity_validation(customer):
    client, _ = customer
    assert put(client, -1, 0).status_code == 422
    assert put(client, 26, 0).status_code == 422
    assert put(client, 1, 0, 'missing').status_code == 404
    assert client.get('/api/cart').json()['items'] == []

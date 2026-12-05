from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
import pytest
from app.main import app
from app.database.session import engine_for
from app.modules.accounts.security import hash_password
from app.modules.orders.models import Order
from app.modules.orders.schemas import CheckoutInput
from app.modules.orders.service import fingerprint
from app.modules.inventory.models import Inventory
from test_shopping import sign_up, put, checkout_data, HEADERS

ORIGIN = {'Origin': 'http://testserver'}
PASSWORD = 'Strong-test-password-123'


@pytest.fixture
def operator(monkeypatch):
    monkeypatch.setenv('WEBPULSE_ADMIN_PASSWORD_HASH', hash_password(PASSWORD))
    monkeypatch.setenv('WEBPULSE_ADMIN_ORIGIN', 'http://testserver')
    monkeypatch.setenv('WEBPULSE_SECURE_COOKIE', 'false')
    with TestClient(app, follow_redirects=False) as client:
        assert client.post('/admin/login', data={'password': PASSWORD}, headers=ORIGIN).status_code == 303
        yield client


def create_order(client, email='fulfillment@example.com'):
    address = sign_up(client, email)
    assert put(client, 2, 0).status_code == 200
    data = checkout_data(client, address)
    response = client.post('/api/orders', headers=HEADERS, json=data)
    assert response.status_code == 200, response.text
    return response.json(), data


def action(client, order_id, version, target, **extra):
    return client.post(f'/admin/orders/{order_id}', headers=ORIGIN,
                       data={'version': str(version), 'action': target, **extra})


def test_cod_workflow_admin_only(operator):
    with TestClient(app, follow_redirects=False) as customer:
        order, data = create_order(customer)
        oid = order['id']
        assert order['status'] == 'confirmed' and order['payment_status'] == 'pending'
        assert customer.get('/admin/orders').status_code == 401
        assert action(customer, oid, 1, 'processing').status_code == 401
        listing = operator.get('/admin/orders?status=confirmed')
        assert listing.status_code == 200 and listing.headers['cache-control'] == 'no-store'
        assert f'/admin/orders/{oid}' in listing.text
        assert '1 new COD orders' in operator.get('/admin').text
        detail = operator.get(f'/admin/orders/{oid}')
        assert 'Demo street' in detail.text and 'Cash on delivery' in detail.text
        assert operator.post(f'/admin/orders/{oid}', data={'version':1,'action':'processing'}).status_code == 403
        assert action(operator, oid, 1, 'collect').status_code == 409
        assert action(operator, oid, 1, 'delivered').status_code == 409
        for version, target in enumerate(('processing', 'packed', 'shipped', 'delivered'), start=1):
            assert action(operator, oid, version, target).status_code == 303
            assert customer.get('/api/orders').json()[0]['status'] == target
            assert action(operator, oid, version, target).status_code == 409
        assert action(operator, oid, 5, 'cancelled', reason='Too late').status_code == 409
        assert action(operator, oid, 5, 'collect').status_code == 303
        assert action(operator, oid, 5, 'collect').status_code == 409
        assert customer.get('/api/orders').json()[0]['payment_status'] == 'collected'
        assert customer.post('/api/orders', headers=HEADERS, json=data).json()['id'] == oid
        with TestClient(app) as other:
            sign_up(other, 'other-fulfillment@example.com')
            assert other.get('/api/orders').json() == []


def test_cancel_restores_once(operator, isolated_database):
    with TestClient(app) as customer:
        with Session(engine_for(isolated_database)) as db:
            initial = db.get(Inventory, 'laptop').stock
        order, _ = create_order(customer)
        oid = order['id']
        assert action(operator, oid, 1, 'cancelled').status_code == 422
        assert action(operator, oid, 1, 'cancelled', reason='Customer request').status_code == 303
        assert action(operator, oid, 1, 'cancelled', reason='Duplicate').status_code == 409
        assert action(operator, oid, 2, 'processing').status_code == 409
        result = customer.get('/api/orders').json()[0]
        assert (result['status'], result['payment_status'], result['cancellation_reason']) == ('cancelled','cancelled','Customer request')
        with Session(engine_for(isolated_database)) as db:
            assert db.get(Inventory, 'laptop').stock == initial


def test_legacy_order_not_reclassified(operator, isolated_database):
    with TestClient(app) as customer:
        order, data = create_order(customer)
        legacy_data = {k: v for k, v in data.items() if k != 'payment_method'}
        with Session(engine_for(isolated_database)) as db:
            row = db.get(Order, order['id'])
            row.status = 'confirmed_demo'
            row.payment_method = 'demo'
            row.payment_status = 'not_applicable'
            row.checkout_fingerprint = fingerprint(CheckoutInput(**legacy_data))
            db.commit()
        assert action(operator, order['id'], 1, 'processing').status_code == 409
        assert action(operator, order['id'], 1, 'collect').status_code == 409
        assert customer.post('/api/orders', headers=HEADERS, json=legacy_data).json()['payment_method'] == 'demo'
        assert customer.post('/api/orders', headers=HEADERS, json=data).status_code == 409


def test_explicit_payment_method_required():
    with TestClient(app) as customer:
        address = sign_up(customer, 'method@example.com')
        assert put(customer, 1, 0).status_code == 200
        data = checkout_data(customer, address)
        missing = {k: v for k, v in data.items() if k != 'payment_method'}
        assert customer.post('/api/orders', headers=HEADERS, json=missing).status_code == 409
        assert customer.post('/api/orders', headers=HEADERS, json={**data,'payment_method':'card'}).status_code == 422
        assert customer.get('/api/orders').json() == []
        assert customer.post('/api/orders', headers=HEADERS, json={**data,'payment_status':'collected'}).json()['payment_status'] == 'pending'


def test_upgrade_preserves_existing_demo_order(isolated_database):
    from pathlib import Path
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import text
    config = Config(str(Path(__file__).resolve().parents[1] / 'alembic.ini'))
    command.downgrade(config, 'authentication_hardening')
    engine = engine_for(isolated_database)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO customers (id, email, display_name, password_hash) VALUES (1, 'legacy@example.test', 'Legacy', 'fixture')"))
        conn.execute(text("INSERT INTO orders (id, customer_id, idempotency_key, status, total_inr) VALUES (1, 1, 'legacy-key', 'confirmed_demo', 1000)"))
    command.upgrade(config, 'head')
    with Session(engine) as db:
        row = db.get(Order, 1)
        assert (row.status, row.payment_method, row.payment_status, row.total_inr) == ('confirmed_demo', 'demo', 'not_applicable', 1000)
        assert row.version == 1 and row.created_at is None

import time
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.main import app
from app.database.session import database_url, engine_for
from app.modules.accounts.models import CustomerSession
from app.modules.accounts.security import token_digest, COOKIE_NAME
from app.modules.accounts.rate_limit import _attempts
from app.modules.users.models import Customer
import pytest

HEADERS = {'Origin': 'http://localhost:5173', 'X-WebPulse-Action': 'account'}
PASSWORD = 'a-strong-test-password'


@pytest.fixture
def client():
    _attempts.clear()
    with TestClient(app) as c:
        yield c
    _attempts.clear()


def register(client, email='customer@example.com'):
    return client.post('/api/account/register', headers=HEADERS, json={'email': email, 'display_name': 'Test Customer', 'password': PASSWORD})


def test_registration_session_and_password_storage(client):
    response = register(client, 'CUSTOMER@example.com')
    assert response.status_code == 201
    assert response.json()['email'] == 'customer@example.com'
    assert 'password_hash' not in response.json()
    assert 'HttpOnly' in response.headers['set-cookie'] and 'SameSite=strict' in response.headers['set-cookie']
    assert response.headers['cache-control'] == 'no-store'
    token = client.cookies.get(COOKIE_NAME)
    with Session(engine_for(database_url())) as db:
        assert db.scalar(select(Customer)).password_hash.startswith('scrypt$')
        assert db.scalar(select(CustomerSession)).token_hash == token_digest(token)
    assert client.get('/api/account/me').status_code == 200


def test_login_rotation_and_logout(client):
    assert register(client).status_code == 201
    previous = client.cookies.get(COOKIE_NAME)
    assert client.post('/api/account/login', headers=HEADERS, json={'email':'customer@example.com','password':PASSWORD}).status_code == 200
    assert client.cookies.get(COOKIE_NAME) != previous
    with TestClient(app) as other:
        other.cookies.set(COOKIE_NAME, previous)
        assert other.get('/api/account/me').status_code == 401
    token = client.cookies.get(COOKIE_NAME)
    assert client.post('/api/account/logout', headers=HEADERS).status_code == 204
    client.cookies.set(COOKIE_NAME, token)
    assert client.get('/api/account/me').status_code == 401


def test_protected_profile_and_mutation_origin(client):
    assert client.get('/api/account/me').status_code == 401
    assert client.post('/api/account/register', json={'email':'customer@example.com','display_name':'Test','password':PASSWORD}).status_code == 403
    assert register(client).status_code == 201
    assert client.patch('/api/account/me', headers={**HEADERS,'Origin':'https://evil.example'}, json={'display_name':'Changed'}).status_code == 403
    assert client.patch('/api/account/me', headers=HEADERS, json={'display_name':'Changed'}).json()['display_name'] == 'Changed'


def test_duplicate_and_invalid_credentials(client):
    assert register(client).status_code == 201
    assert register(client, 'CUSTOMER@example.com').status_code == 409
    assert client.post('/api/account/login', headers=HEADERS, json={'email':'customer@example.com','password':'wrong'}).status_code == 401
    invalid = client.post('/api/account/register', headers=HEADERS, json={'email':'bad','display_name':'Test','password':'short'})
    assert invalid.status_code == 422
    assert 'short' not in invalid.text


def test_address_ownership(client):
    assert register(client).status_code == 201
    data = {'recipient':'Test','street':'Example street','city':'Pune','postal_code':'411001'}
    response = client.post('/api/account/addresses', headers=HEADERS, json=data)
    assert response.status_code == 201
    address_id = response.json()['id']
    assert len(client.get('/api/account/addresses').json()) == 1
    with TestClient(app) as other:
        assert register(other, 'other@example.com').status_code == 201
        assert other.get('/api/account/addresses').json() == []
        assert other.delete(f'/api/account/addresses/{address_id}', headers=HEADERS).status_code == 404
    assert client.delete(f'/api/account/addresses/{address_id}', headers=HEADERS).status_code == 204
    assert client.get('/api/account/addresses').json() == []


def test_expired_session_and_disabled_customer(client):
    assert register(client).status_code == 201
    with Session(engine_for(database_url())) as db:
        db.scalar(select(CustomerSession)).expires_at = int(time.time()) - 1
        db.commit()
    assert client.get('/api/account/me').status_code == 401
    with Session(engine_for(database_url())) as db:
        db.scalar(select(Customer)).is_active = False
        db.commit()
    assert client.post('/api/account/login', headers=HEADERS, json={'email':'customer@example.com','password':PASSWORD}).status_code == 401


def test_rate_limit(client):
    from app.modules.accounts.rate_limit import limit_attempts
    for _ in range(20):
        limit_attempts('auth:testclient')
    assert client.post('/api/account/login', headers=HEADERS, json={'email':'customer@example.com','password':PASSWORD}).status_code == 429

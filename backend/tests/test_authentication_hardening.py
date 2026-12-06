import base64
import hashlib
import hmac
import struct
import time
from fastapi import HTTPException
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from app.main import app
from app.database.session import database_url, engine_for
from app.modules.accounts import hardening
from app.modules.accounts.models import AuthChallenge, CustomerSession
from app.modules.accounts.security import COOKIE_NAME, hash_password
from app.modules.users.models import Customer

HEADERS = {'Origin':'http://localhost:5173', 'X-WebPulse-Action':'account'}
PASSWORD = 'a-strong-test-password'
EMAIL = 'test@example.com'

@pytest.fixture
def hardened(monkeypatch):
    monkeypatch.setenv('WEBPULSE_AUTH_HARDENING','1')
    monkeypatch.setenv('WEBPULSE_OTP_SECRET','test-secret-'*4)
    monkeypatch.setenv('WEBPULSE_TURNSTILE_SITE_KEY','test-public-key')
    sent = []
    def bot(token, origin):
        if token != 'valid': raise HTTPException(403,'Security check failed')
    monkeypatch.setattr(hardening, 'verify_bot', bot)
    monkeypatch.setattr(hardening, 'send_otp', lambda email, code, purpose: sent.append((email,code,purpose)))
    real_consume = hardening.consume
    def consume(key, *args, **kwargs):
        # Permit multiple emails in a test without waiting one minute; all other counters real.
        if key.startswith('mail:minute:'): return
        return real_consume(key,*args,**kwargs)
    monkeypatch.setattr(hardening,'consume',consume)
    with TestClient(app) as client:
        yield client, sent


def post(client, path, **data):
    return client.post('/api/account/'+path, headers=HEADERS,json=data)


def register(client, token='valid'):
    return post(client,'register',email=EMAIL,display_name='Test',password=PASSWORD,bot_token=token)


def verify(client, response, code, **kwargs):
    return post(client,'verify',challenge_id=response.json()['challenge_id'],code=code,**kwargs)


def test_registration_and_login_require_otp(hardened):
    client,sent=hardened
    assert register(client, 'invalid').status_code == 403
    pending=register(client)
    assert pending.status_code == 202 and COOKIE_NAME not in client.cookies
    assert client.get('/api/account/me').status_code == 401
    with Session(engine_for(database_url())) as db:
        assert db.scalar(select(func.count()).select_from(Customer)) == 0
        row=db.get(AuthChallenge,pending.json()['challenge_id'])
        assert row.code_hash != sent[-1][1] and row.password_hash != PASSWORD
    code=sent[-1][1]
    assert verify(client,pending,'000000' if code!='000000' else '111111').status_code==400
    assert verify(client,pending,code).status_code==200
    assert client.get('/api/account/me').status_code==200
    assert verify(client,pending,code).status_code==400
    with Session(engine_for(database_url())) as db:
        assert db.scalar(select(Customer)).email_verified_at is not None
        assert db.scalar(select(CustomerSession)).otp_verified
    assert post(client,'logout').status_code==204
    pending=post(client,'login',email=EMAIL,password=PASSWORD,bot_token='valid')
    assert pending.status_code==202 and client.get('/api/account/me').status_code==401
    assert verify(client,pending,sent[-1][1]).status_code==200


def test_expiry_attempt_limits_and_delivery_failure(hardened, monkeypatch):
    client,sent=hardened
    pending=register(client)
    code=sent[-1][1]
    wrong='000000' if code!='000000' else '111111'
    for _ in range(5): assert verify(client,pending,wrong).status_code==400
    assert verify(client,pending,code).status_code==400
    pending=register(client)
    with Session(engine_for(database_url())) as db:
        row=db.get(AuthChallenge,pending.json()['challenge_id']);row.expires_at=0;db.commit()
    assert verify(client,pending,sent[-1][1]).status_code==400
    def unavailable(*args): raise HTTPException(503,'Email unavailable')
    monkeypatch.setattr(hardening,'send_otp',unavailable)
    assert register(client).status_code==503
    assert client.get('/api/account/me').status_code==401


def test_reset_revokes_all_sessions(hardened):
    client,sent=hardened
    pending=register(client); assert verify(client,pending,sent[-1][1]).status_code==200
    old=client.cookies.get(COOKIE_NAME)
    pending=post(client,'reset',email=EMAIL,bot_token='valid')
    assert pending.status_code==202
    assert verify(client,pending,sent[-1][1],new_password='a-different-password').json()=={'reset':True}
    client.cookies.set(COOKIE_NAME,old)
    assert client.get('/api/account/me').status_code==401
    assert post(client,'login',email=EMAIL,password=PASSWORD,bot_token='valid').status_code==401
    pending=post(client,'login',email=EMAIL,password='a-different-password',bot_token='valid')
    assert verify(client,pending,sent[-1][1]).status_code==200


def test_old_session_cannot_bypass_otp(hardened, monkeypatch):
    client,sent=hardened
    monkeypatch.delenv('WEBPULSE_AUTH_HARDENING')
    assert register(client).status_code==201
    assert client.get('/api/account/me').status_code==200
    monkeypatch.setenv('WEBPULSE_AUTH_HARDENING','1')
    assert client.get('/api/account/me').status_code==401
    pending=post(client,'login',email=EMAIL,password=PASSWORD,bot_token='valid')
    assert verify(client,pending,sent[-1][1]).status_code==200
    assert client.get('/api/account/me').status_code==200


def test_admin_totp_and_replay(hardened, monkeypatch):
    client,_=hardened
    secret=b'12345678901234567890'
    monkeypatch.setenv('WEBPULSE_ADMIN_TOTP_SECRET',base64.b32encode(secret).decode())
    monkeypatch.setenv('WEBPULSE_ADMIN_PASSWORD_HASH',hash_password(PASSWORD))
    step=int(time.time())//30
    value=hmac.new(secret,struct.pack('>Q',step),hashlib.sha1).digest()
    offset=value[-1]&15
    code=str((int.from_bytes(value[offset:offset+4],'big')&0x7fffffff)%1000000).zfill(6)
    def login(code): return client.post('/admin/login',headers={'Origin':'http://127.0.0.1:8000'},data={'password':PASSWORD,'code':code},follow_redirects=False)
    assert login('').status_code==401
    assert login(code).status_code==303
    assert login(code).status_code==429


def test_db_counter_and_body_limits(hardened):
    client,_=hardened
    hardening.consume('test',2,3600);hardening.consume('test',2,3600)
    with pytest.raises(HTTPException) as e: hardening.consume('test',2,3600)
    assert e.value.status_code==429
    assert client.post('/api/account/login',headers=HEADERS,json={'password':'x'*33000}).status_code==413
    config=client.get('/api/account/security-config')
    assert config.json()=={'enabled':True,'site_key':'test-public-key'}
    assert 'frame-ancestors' in config.headers['content-security-policy']
    assert config.headers['cache-control']=='no-store'


def test_production_config_fails_closed(monkeypatch):
    monkeypatch.delenv('WEBPULSE_OTP_SECRET',raising=False)
    with pytest.raises(HTTPException): hardening.validate_config()
    monkeypatch.setenv('WEBPULSE_DATABASE_URL','postgresql://user:pass@localhost/db')
    assert hardening.enabled()


@pytest.mark.parametrize('failure', [None, 'oauth_http', 'oauth_missing', 'send_http', 'send_missing'])
def test_gmail_provider_response(monkeypatch, failure, caplog):
    import json
    from io import BytesIO
    from email import message_from_bytes, policy
    from urllib.parse import parse_qs
    from urllib.error import HTTPError
    monkeypatch.setenv('WEBPULSE_GMAIL_CLIENT_ID', 'test-client')
    monkeypatch.setenv('WEBPULSE_GMAIL_CLIENT_SECRET', 'test-secret')
    monkeypatch.setenv('WEBPULSE_GMAIL_REFRESH_TOKEN', 'test-refresh')
    monkeypatch.setenv('WEBPULSE_GMAIL_SENDER_EMAIL', 'sender@example.com')
    calls = []

    class Response(BytesIO):
        status = 200

    def send(request, timeout):
        calls.append(request.full_url)
        assert timeout == 10
        if len(calls) == 1:
            assert request.full_url == 'https://oauth2.googleapis.com/token'
            assert parse_qs(request.data.decode()) == {'client_id':['test-client'], 'client_secret':['test-secret'], 'refresh_token':['test-refresh'], 'grant_type':['refresh_token']}
            if failure == 'oauth_http':
                raise HTTPError(request.full_url, 400, 'invalid_grant', {}, None)
            return Response(json.dumps({} if failure == 'oauth_missing' else {'access_token':'test-access', 'token_type':'Bearer'}).encode())
        assert request.full_url == 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
        assert request.get_header('Authorization') == 'Bearer test-access'
        message = message_from_bytes(base64.urlsafe_b64decode(json.loads(request.data)['raw']), policy=policy.default)
        assert str(message['From']) == 'PulseStore <sender@example.com>'
        assert str(message['To']) == EMAIL
        assert str(message['Subject']) == 'Your PulseStore sign-in code'
        assert '123456' in message.get_content()
        if failure == 'send_http':
            raise HTTPError(request.full_url, 403, 'forbidden', {}, None)
        return Response(json.dumps({} if failure == 'send_missing' else {'id':'sent-message'}).encode())

    monkeypatch.setattr(hardening, 'urlopen', send)
    if failure is None:
        hardening.send_otp(EMAIL, '123456', 'login')
    else:
        with pytest.raises(HTTPException) as e:
            hardening.send_otp(EMAIL, '123456', 'login')
        assert e.value.status_code == 503
    assert len(calls) == (1 if failure in ('oauth_http','oauth_missing') else 2)
    for private in ('test-secret','test-refresh','test-access','123456',EMAIL):
        assert private not in caplog.text


def test_counter_does_not_depend_on_insert_rowcount(hardened, monkeypatch, caplog):
    from sqlalchemy.engine import CursorResult
    # Reproduce drivers that report an unknown INSERT rowcount, even for a
    # successful upsert. The returned row, not cursor metadata, is authoritative.
    monkeypatch.setattr(CursorResult, 'rowcount', property(lambda self: -1))
    key = 'customer:email:private-counter@example.com'
    hardening.consume(key, 2, 900)
    hardening.consume(key, 2, 900)
    with pytest.raises(HTTPException) as error:
        hardening.consume(key, 2, 900)
    assert error.value.status_code == 429
    assert int(error.value.headers['Retry-After']) > 0
    assert 'auth_event=rate_limited_customer_email' in caplog.text
    assert 'private-counter@example.com' not in caplog.text
    # An independent email must still be accepted.
    hardening.consume('customer:email:another@example.com', 2, 900)
    from app.modules.accounts.models import SecurityCounter
    with Session(engine_for(database_url())) as db:
        counts = sorted(db.scalars(select(SecurityCounter.count)).all())
    assert counts == [1, 2]

"""No credentials or OTP values in logs, responses, or persistent plaintext."""
import base64
from email.message import EmailMessage
from email.headerregistry import Address
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import struct
import time
from urllib.parse import urlencode, urlsplit
from urllib.request import Request as URLRequest, urlopen
from fastapi import HTTPException
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session
from app.database.session import database_url, engine_for
from .models import SecurityCounter

log = logging.getLogger('webpulse.security')
REQUIRED = ('WEBPULSE_OTP_SECRET', 'WEBPULSE_GMAIL_CLIENT_ID', 'WEBPULSE_GMAIL_CLIENT_SECRET',
            'WEBPULSE_GMAIL_REFRESH_TOKEN', 'WEBPULSE_GMAIL_SENDER_EMAIL',
            'WEBPULSE_TURNSTILE_SITE_KEY', 'WEBPULSE_TURNSTILE_SECRET', 'WEBPULSE_ADMIN_TOTP_SECRET')


def enabled():
    # A shared PostgreSQL database must never accept the local SQLite demo auth path.
    return (os.getenv('WEBPULSE_AUTH_HARDENING') == '1' or os.getenv('WEBPULSE_SERVE_STOREFRONT') == '1'
            or os.getenv('WEBPULSE_DATABASE_URL', '').strip().startswith(('postgres:', 'postgresql:', 'postgresql+')))


def setting(name):
    value = os.getenv(name, '').strip()
    if not value:
        raise HTTPException(503, 'Security service is not configured.')
    return value


def totp_key():
    raw = setting('WEBPULSE_ADMIN_TOTP_SECRET').upper()
    try:
        key = base64.b32decode(raw + '=' * (-len(raw) % 8))
        if len(key) < 20:
            raise ValueError()
        return key
    except (ValueError, TypeError):
        raise HTTPException(503, 'Operator verification is not configured.') from None


def validate_config():
    for name in REQUIRED:
        setting(name)
    if len(setting('WEBPULSE_OTP_SECRET')) < 32:
        raise HTTPException(503, 'OTP secret must have at least 32 characters.')
    totp_key()
    if setting('WEBPULSE_TURNSTILE_SITE_KEY') in ('1x00000000000000000000AA', '2x00000000000000000000AB', '1x00000000000000000000BB', '2x00000000000000000000BB', '3x00000000000000000000FF') or re.fullmatch(r'[123]x0{20,}[A-Z]{2}', setting('WEBPULSE_TURNSTILE_SECRET')):
        raise HTTPException(503, 'Use real Turnstile credentials in production.')


def digest(value):
    return hmac.new(setting('WEBPULSE_OTP_SECRET').encode(), value.encode(), hashlib.sha256).hexdigest()


def audit(event):
    # Event labels are constants; never log email, request body, token, IP or OTP.
    log.warning('auth_event=%s', event)


def consume(key, maximum, seconds, *, window=None):
    """Atomic database-backed counter, independent transaction survives auth failure."""
    now = int(time.time())
    start = now // seconds * seconds if window is None else window
    table = SecurityCounter.__table__
    with Session(engine_for(database_url())) as db:
        insert = pg_insert if db.bind.dialect.name == 'postgresql' else sqlite_insert
        db.execute(delete(SecurityCounter).where(SecurityCounter.expires_at <= now))
        stmt = insert(table).values(key=digest(key), window=start, count=1,
                                    expires_at=max(start + seconds, now + 1))
        stmt = stmt.on_conflict_do_update(index_elements=['key','window'],
            set_={'count': table.c.count + 1}, where=table.c.count < maximum)
        # INSERT rowcount is not portable across drivers (including psycopg).
        # RETURNING emits a row only when the atomic insert/update was accepted.
        accepted_count = db.execute(stmt.returning(table.c.count)).scalar_one_or_none()
        db.commit()
        if accepted_count is None:
            category = ':'.join(key.split(':', 2)[:2])
            safe_categories = {'customer:ip', 'customer:email', 'otp:ip',
                               'admin:ip', 'admin:global', 'admin:totp',
                               'mail:minute', 'mail:hour', 'mail:global'}
            audit('rate_limited_' + (category.replace(':', '_') if category in safe_categories else 'other'))
            raise HTTPException(429, 'Too many attempts. Try again later.', headers={'Retry-After': str(max(1, start + seconds - now))})


def auth_limit(request, email=None, scope='customer'):
    host = request.client.host if request.client else 'unknown'
    consume(f'{scope}:ip:{host}', 20 if scope == 'customer' else 8, 60)
    if scope == 'admin':
        consume('admin:global', 20, 300)
    if email:
        consume(f'{scope}:email:{email}', 10, 900)


def verify_bot(token, origin):
    if not isinstance(token, str) or not 1 <= len(token) <= 2048:
        raise HTTPException(403, 'Complete the security check.')
    payload = urlencode({'secret': setting('WEBPULSE_TURNSTILE_SECRET'), 'response': token}).encode()
    try:
        with urlopen(URLRequest('https://challenges.cloudflare.com/turnstile/v0/siteverify', data=payload), timeout=8) as response:
            result = json.loads(response.read(16384))
    except Exception:
        raise HTTPException(503, 'Security check unavailable. Try again.') from None
    if not isinstance(result, dict) or not result.get('success') or result.get('hostname') != urlsplit(origin).hostname or result.get('action') != 'account':
        audit('bot_rejected')
        raise HTTPException(403, 'Security check failed. Try again.')


def send_otp(email, code, purpose):
    subject = {'register':'Verify your PulseStore email', 'login':'Your PulseStore sign-in code', 'reset':'Reset your PulseStore password'}[purpose]
    # Obtain a short-lived access token over HTTPS. Never persist or log it.
    # The refresh token is provisioned once by the operator with gmail.send scope.
    stage = 'oauth'
    try:
        form = urlencode({
            'client_id': setting('WEBPULSE_GMAIL_CLIENT_ID'),
            'client_secret': setting('WEBPULSE_GMAIL_CLIENT_SECRET'),
            'refresh_token': setting('WEBPULSE_GMAIL_REFRESH_TOKEN'),
            'grant_type': 'refresh_token',
        }).encode()
        request = URLRequest('https://oauth2.googleapis.com/token', data=form,
                             headers={'Content-Type': 'application/x-www-form-urlencoded'})
        with urlopen(request, timeout=10) as response:
            if response.status != 200:
                raise ValueError()
            token = json.loads(response.read(65536))
        access = token.get('access_token')
        if not isinstance(access, str) or not access or token.get('token_type', '').lower() != 'bearer':
            raise ValueError()
        stage = 'send'
        message = EmailMessage()
        message['From'] = Address(display_name='PulseStore', addr_spec=setting('WEBPULSE_GMAIL_SENDER_EMAIL'))
        message['To'] = Address(addr_spec=email)
        message['Subject'] = subject
        message.set_content(f'Your verification code is {code}. It expires in 5 minutes. Never share this code. If you did not request it, ignore this email.')
        payload = json.dumps({'raw': base64.urlsafe_b64encode(message.as_bytes()).decode('ascii')}).encode()
        request = URLRequest('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', data=payload,
                             headers={'Authorization': 'Bearer ' + access, 'Content-Type': 'application/json'})
        with urlopen(request, timeout=10) as response:
            if response.status != 200:
                raise ValueError()
            result = json.loads(response.read(65536))
            if not isinstance(result.get('id'), str) or not result['id']:
                raise ValueError()
    except Exception:
        audit('email_oauth_failed' if stage == 'oauth' else 'email_delivery_failed')
        raise HTTPException(503, 'Unable to send verification email. Try again later.') from None


def verify_admin_totp(code):
    if not isinstance(code, str) or not re.fullmatch(r'[0-9]{6}', code):
        return False
    key = totp_key()
    now = int(time.time()) // 30
    for step in (now, now-1, now+1):
        value = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest()
        offset = value[-1] & 15
        expected = str((int.from_bytes(value[offset:offset+4], 'big') & 0x7fffffff) % 1000000).zfill(6)
        if hmac.compare_digest(expected, code):
            consume('admin:totp:'+hashlib.sha256(key).hexdigest(), 1, 90, window=step*30)
            return True
    return False

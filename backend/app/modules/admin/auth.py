import hashlib
import os
import re
import secrets
import time
from fastapi import HTTPException, Request, Response
from sqlalchemy import delete
from sqlalchemy.orm import Session
from app.modules.accounts.security import secure_cookie, token_digest, verify_password
from .models import AdminSession
from app.modules.accounts import hardening
from .videos import MAX_VIDEO_REQUEST

COOKIE = 'webpulse_admin'
TTL = 2 * 60 * 60
MAX_REQUEST = 12 * 1024 * 1024


def configured_hash() -> str:
    value = os.getenv('WEBPULSE_ADMIN_PASSWORD_HASH', '')
    if not re.fullmatch(r'scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}', value):
        raise HTTPException(404, 'Admin panel not configured')
    return value


def credential_version(value: str) -> str:
    if hardening.enabled():
        value += ":totp:" + hashlib.sha256(hardening.totp_key()).hexdigest()
    return hashlib.sha256(value.encode()).hexdigest()


def trusted_post(request: Request) -> None:
    configured_hash()
    if request.headers.get('origin') != os.getenv('WEBPULSE_ADMIN_ORIGIN', 'http://127.0.0.1:8000'):
        raise HTTPException(403, 'Untrusted admin request')
    # Browser form submissions have a length. Reject streaming/chunked uploads.
    lengths = request.headers.getlist('content-length')
    if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit() or request.headers.get('transfer-encoding'):
        raise HTTPException(411, 'Content length required')
    try:
        length = int(lengths[0])
    except ValueError:
        raise HTTPException(413, 'Request too large') from None
    limit = (MAX_VIDEO_REQUEST if re.fullmatch(r'/admin/products/[^/]+/video', request.url.path)
             else 4 * 5 * 1024 * 1024 + 64 * 1024 if re.fullmatch(r'/admin/products/[^/]+/gallery', request.url.path)
             else MAX_REQUEST if request.url.path.startswith('/admin/products/') else 8192)
    if length > limit:
        raise HTTPException(413, 'Request too large')


def current_session(request: Request, db: Session) -> AdminSession | None:
    version = credential_version(configured_hash())
    token = request.cookies.get(COOKIE, '')
    if not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
        return None
    row = db.get(AdminSession, token_digest(token))
    if row is None or row.expires_at <= int(time.time()) or not secrets.compare_digest(row.credential_version, version):
        return None
    return row


def require_admin(request: Request, db: Session) -> AdminSession:
    row = current_session(request, db)
    if row is None:
        raise HTTPException(401, 'Admin sign-in required')
    return row


def sign_in(request: Request, db: Session, password: str, response: Response, code: str = "") -> bool:
    encoded = configured_hash()
    if not 12 <= len(password) <= 128 or not verify_password(password, encoded):
        return False
    if hardening.enabled() and not hardening.verify_admin_totp(code):
        hardening.audit("admin_totp_rejected")
        return False
    old = current_session(request, db)
    if old:
        db.delete(old)
    now = int(time.time())
    db.execute(delete(AdminSession).where(AdminSession.expires_at <= now))
    token = secrets.token_urlsafe(32)
    db.add(AdminSession(token_hash=token_digest(token), credential_version=credential_version(encoded), expires_at=now+TTL))
    db.commit()
    response.set_cookie(COOKIE, token, max_age=TTL, httponly=True, secure=secure_cookie(), samesite='strict', path='/admin')
    return True

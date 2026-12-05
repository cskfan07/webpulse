import hmac
import secrets
import time
from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from app.modules.users.models import Customer
from .models import AuthChallenge, CustomerSession
from .security import hash_password
from .hardening import audit, digest
from . import hardening


def begin(db, purpose, email, customer=None, password=None, name=None):
    # Separate counters prevent email bombing and cap transactional-email consumption.
    # No network call while holding the challenge transaction.
    customer_id = customer.id if customer else None
    password_hash = customer.password_hash if customer else hash_password(password) if password else None
    db.commit()
    hardening.consume('mail:minute:'+email, 1, 60)
    hardening.consume('mail:hour:'+email, 5, 3600)
    hardening.consume('mail:global', 100, 86400)
    now = int(time.time())
    challenge_id = secrets.token_urlsafe(32)
    code = str(secrets.randbelow(1000000)).zfill(6)
    db.execute(delete(AuthChallenge).where(AuthChallenge.expires_at <= now))
    db.add(AuthChallenge(id=challenge_id, purpose=purpose, email=email, customer_id=customer_id,
                         password_hash=password_hash, display_name=name, code_hash=digest(challenge_id+':'+code),
                         expires_at=now+300, attempts=0))
    db.commit()
    try:
        hardening.send_otp(email, code, purpose)
    except HTTPException:
        db.execute(delete(AuthChallenge).where(AuthChallenge.id == challenge_id)); db.commit()
        raise
    audit('challenge_sent_'+purpose)
    return {'challenge_id': challenge_id, 'purpose': purpose, 'expires_in': 300}


def finish(db, challenge_id, code, new_password=None):
    now = int(time.time())
    # UPDATE obtains a write lock on SQLite/Postgres, prevents parallel successful consumption.
    result = db.execute(update(AuthChallenge).where(AuthChallenge.id == challenge_id,
        AuthChallenge.expires_at > now, AuthChallenge.attempts < 5).values(attempts=AuthChallenge.attempts+1))
    if result.rowcount != 1:
        db.rollback(); audit('challenge_expired_or_exhausted')
        raise HTTPException(400, 'Code expired or attempts exhausted. Start again.')
    row = db.get(AuthChallenge, challenge_id)
    if not hmac.compare_digest(row.code_hash, digest(challenge_id+':'+code)):
        db.commit(); audit('otp_rejected')
        raise HTTPException(400, 'Invalid verification code.')
    if row.purpose == 'reset' and new_password is None:
        db.commit(); raise HTTPException(422, 'Enter a new password.')
    # Serialize customer changes, including password reset and first verification.
    if row.purpose == 'register':
        customer = Customer(email=row.email, display_name=row.display_name, password_hash=row.password_hash, email_verified_at=now)
        db.add(customer)
    else:
        locked = db.execute(update(Customer).where(Customer.id == row.customer_id,
            Customer.is_active.is_(True), Customer.password_hash == row.password_hash).values(display_name=Customer.display_name))
        if locked.rowcount != 1:
            db.delete(row); db.commit()
            raise HTTPException(400, 'Account changed. Start again.')
        customer = db.get(Customer, row.customer_id)
        if row.purpose == 'reset' or customer.email_verified_at is None:
            db.execute(delete(CustomerSession).where(CustomerSession.customer_id == customer.id))
        if row.purpose == 'reset':
            customer.password_hash = hash_password(new_password)
        customer.email_verified_at = now
    purpose = row.purpose
    db.delete(row)
    try:
        db.flush()
    except IntegrityError:
        db.rollback(); raise HTTPException(409, 'Unable to complete registration. Sign in instead.') from None
    audit('otp_verified_'+purpose)
    return customer, purpose

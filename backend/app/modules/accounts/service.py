import secrets
import time
from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.modules.users.models import Customer
from .models import CustomerSession, CustomerAddress
from .schemas import RegisterInput, LoginInput, AddressInput
from .security import hash_password, verify_password, token_digest, SESSION_SECONDS

# Perform comparable password work even when the email does not exist.
DUMMY_HASH = hash_password(secrets.token_urlsafe(24))


def register_customer(db: Session, data: RegisterInput) -> Customer:
    customer = Customer(email=data.email, display_name=data.display_name, password_hash=hash_password(data.password))
    db.add(customer)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'Unable to register this account') from None
    db.refresh(customer)
    return customer


def authenticate(db: Session, data: LoginInput) -> Customer:
    customer = db.scalar(select(Customer).where(Customer.email == data.email))
    valid = verify_password(data.password, customer.password_hash if customer else DUMMY_HASH)
    if not valid or not customer or not customer.is_active:
        raise HTTPException(401, 'Invalid email or password')
    return customer


def create_session(db: Session, customer: Customer, previous_token: str | None, *, otp_verified: bool = False) -> str:
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute(delete(CustomerSession).where(CustomerSession.expires_at <= now))
    if previous_token:
        db.execute(delete(CustomerSession).where(CustomerSession.token_hash == token_digest(previous_token)))
    db.add(CustomerSession(token_hash=token_digest(token), customer_id=customer.id, expires_at=now + SESSION_SECONDS, otp_verified=otp_verified))
    db.commit()
    return token


def get_customer(db: Session, token: str | None) -> Customer:
    if token and len(token) <= 128:
        from .hardening import enabled
        query = select(Customer).join(CustomerSession).where(
            CustomerSession.token_hash == token_digest(token), CustomerSession.expires_at > int(time.time()), Customer.is_active.is_(True))
        if enabled():
            query = query.where(Customer.email_verified_at.is_not(None), CustomerSession.otp_verified.is_(True))
        customer = db.scalar(query)
        if customer:
            return customer
    raise HTTPException(401, 'Sign in required')


def revoke_session(db: Session, token: str | None) -> None:
    if token:
        db.execute(delete(CustomerSession).where(CustomerSession.token_hash == token_digest(token)))
        db.commit()


def list_addresses(db: Session, customer_id: int) -> list[CustomerAddress]:
    return list(db.scalars(select(CustomerAddress).where(CustomerAddress.customer_id == customer_id).order_by(CustomerAddress.id)))


def add_address(db: Session, customer_id: int, data: AddressInput) -> CustomerAddress:
    address = CustomerAddress(customer_id=customer_id, **data.model_dump())
    db.add(address)
    db.commit()
    db.refresh(address)
    return address


def remove_address(db: Session, customer_id: int, address_id: int) -> None:
    address = db.scalar(select(CustomerAddress).where(CustomerAddress.id == address_id, CustomerAddress.customer_id == customer_id))
    if not address:
        raise HTTPException(404, 'Address not found')
    db.delete(address)
    db.commit()

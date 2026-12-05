from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy import select, delete
from .models import CustomerSession
from .security import token_digest
from . import hardening, verification
from .schemas import ChallengeOutput, VerifyInput, ResetInput
import secrets
from app.core.config import ALLOWED_ORIGINS
from app.database.session import get_session
from app.modules.users.models import Customer
from . import service
from .schemas import LoginInput, RegisterInput, CustomerOutput, ProfileInput, AddressInput, AddressOutput
from .security import COOKIE_NAME, SESSION_SECONDS, secure_cookie
from .rate_limit import limit_attempts
from .saved import SavedUpdate, read_saved, update_saved
from .actions import AccountAction, apply_action
from app.modules.cart.service import lock_customer

router = APIRouter(prefix='/api/account', tags=['accounts'])


def require_same_origin(request: Request) -> None:
    # No cross-origin credentialed API; mutation requests must carry a trusted Origin.
    if request.headers.get('origin') not in ALLOWED_ORIGINS or request.headers.get('x-webpulse-action') != 'account':
        raise HTTPException(403, 'Untrusted account request')


def current_customer(request: Request, db: Session = Depends(get_session), expected_customer_id: int | None = None) -> Customer:
    customer = service.get_customer(db, request.cookies.get(COOKIE_NAME))
    if expected_customer_id is not None and expected_customer_id != customer.id:
        raise HTTPException(403, "Account changed. Sign in again.")
    return customer


def issue_cookie(response: Response, token: str) -> None:
    response.set_cookie(COOKIE_NAME, token, max_age=SESSION_SECONDS, httponly=True,
                        secure=secure_cookie(), samesite='strict', path='/api')


@router.post('/register', response_model=CustomerOutput | ChallengeOutput, status_code=201, dependencies=[Depends(require_same_origin)])
def register(data: RegisterInput, request: Request, response: Response, db: Session = Depends(get_session)):
    if hardening.enabled():
        hardening.auth_limit(request, data.email)
        hardening.verify_bot(data.bot_token, request.headers['origin'])
        response.status_code = 202
        if db.scalar(select(Customer.id).where(Customer.email == data.email)) is not None:
            # Do not reveal existing registration through the initial response.
            return {'challenge_id': secrets.token_urlsafe(32), 'purpose': 'register', 'expires_in': 300}
        return verification.begin(db, 'register', data.email, password=data.password, name=data.display_name)
    limit_attempts(f'auth:{request.client.host if request.client else "unknown"}')
    customer = service.register_customer(db, data)
    issue_cookie(response, service.create_session(db, customer, request.cookies.get(COOKIE_NAME)))
    return customer


@router.post('/login', response_model=CustomerOutput | ChallengeOutput, dependencies=[Depends(require_same_origin)])
def login(data: LoginInput, request: Request, response: Response, db: Session = Depends(get_session)):
    if hardening.enabled():
        hardening.auth_limit(request, data.email)
        hardening.verify_bot(data.bot_token, request.headers['origin'])
        customer = service.authenticate(db, data)
        response.status_code = 202
        return verification.begin(db, 'login', data.email, customer=customer)
    limit_attempts(f'auth:{request.client.host if request.client else "unknown"}')
    customer = service.authenticate(db, data)
    issue_cookie(response, service.create_session(db, customer, request.cookies.get(COOKIE_NAME)))
    return customer


@router.post('/logout', status_code=204, dependencies=[Depends(require_same_origin)])
def logout(request: Request, response: Response, db: Session = Depends(get_session), expected_customer_id: int | None = None):
    if expected_customer_id is not None:
        current_customer(request, db, expected_customer_id)
    service.revoke_session(db, request.cookies.get(COOKIE_NAME))
    response.delete_cookie(COOKIE_NAME, path='/api', httponly=True, secure=secure_cookie(), samesite='strict')


@router.get('/me', response_model=CustomerOutput)
def profile(customer: Customer = Depends(current_customer)):
    return customer


@router.patch('/me', response_model=CustomerOutput, dependencies=[Depends(require_same_origin)])
def update_profile(data: ProfileInput, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    lock_customer(db, customer.id)
    customer.display_name = data.display_name
    db.commit()
    db.refresh(customer)
    return customer


@router.get('/addresses', response_model=list[AddressOutput])
def addresses(customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return service.list_addresses(db, customer.id)


@router.post('/addresses', response_model=AddressOutput, status_code=201, dependencies=[Depends(require_same_origin)])
def create_address(data: AddressInput, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    lock_customer(db, customer.id)
    return service.add_address(db, customer.id, data)


@router.delete('/addresses/{address_id}', status_code=204, dependencies=[Depends(require_same_origin)])
def delete_address(address_id: int, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    service.remove_address(db, customer.id, address_id)


@router.get('/saved-products')
def saved_products(customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return read_saved(db, customer.id)


@router.put('/saved-products', dependencies=[Depends(require_same_origin)])
def save_products(data: SavedUpdate, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return update_saved(db, customer.id, data)


@router.post('/actions', dependencies=[Depends(require_same_origin)])
def account_action(data: AccountAction, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return apply_action(db, customer.id, data)


@router.get('/security-config')
def security_config():
    return {'enabled': hardening.enabled(), 'site_key': hardening.setting('WEBPULSE_TURNSTILE_SITE_KEY') if hardening.enabled() else None}


@router.post('/verify', dependencies=[Depends(require_same_origin)])
def verify(data: VerifyInput, request: Request, response: Response, db: Session = Depends(get_session)):
    if not hardening.enabled():
        raise HTTPException(404, 'Verification unavailable')
    hardening.auth_limit(request, scope='otp')
    customer, purpose = verification.finish(db, data.challenge_id, data.code, data.new_password)
    if purpose == 'reset':
        db.commit()
        response.delete_cookie(COOKIE_NAME, path='/api', httponly=True, secure=secure_cookie(), samesite='strict')
        return {'reset': True}
    issue_cookie(response, service.create_session(db, customer, request.cookies.get(COOKIE_NAME), otp_verified=True))
    return CustomerOutput.model_validate(customer)


@router.post('/reset', response_model=ChallengeOutput, status_code=202, dependencies=[Depends(require_same_origin)])
def reset(data: ResetInput, request: Request, db: Session = Depends(get_session)):
    if not hardening.enabled():
        raise HTTPException(404, 'Password recovery unavailable')
    hardening.auth_limit(request, data.email)
    hardening.verify_bot(data.bot_token, request.headers['origin'])
    customer = db.scalar(select(Customer).where(Customer.email == data.email, Customer.is_active.is_(True)))
    if customer is None:
        return {'challenge_id': secrets.token_urlsafe(32), 'purpose': 'reset', 'expires_in': 300}
    return verification.begin(db, 'reset', data.email, customer=customer)


@router.post('/sessions/revoke-others', status_code=204, dependencies=[Depends(require_same_origin)])
def revoke_others(request: Request, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    lock_customer(db, customer.id)
    db.execute(delete(CustomerSession).where(CustomerSession.customer_id == customer.id,
        CustomerSession.token_hash != token_digest(request.cookies[COOKIE_NAME])))
    db.commit()
    hardening.audit('other_sessions_revoked')

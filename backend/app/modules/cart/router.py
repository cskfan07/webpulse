from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.database.session import get_session
from app.modules.accounts.router import current_customer, require_same_origin
from app.modules.users.models import Customer
from .schemas import CartOutput, CartUpdate, CartRecoveryInput
from .recovery import recover_cart
from .service import read_cart, change_cart

router = APIRouter(prefix='/api/cart', tags=['cart'])


@router.get('', response_model=CartOutput)
def get_cart(customer_id: int | None = None, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    if customer_id is not None and customer_id != customer.id:
        raise HTTPException(403, "Bag belongs to a different account")
    return read_cart(db, customer.id)


@router.put('/items', response_model=CartOutput, dependencies=[Depends(require_same_origin)])
def update_cart(data: CartUpdate, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    if data.customer_id is not None and data.customer_id != customer.id:
        raise HTTPException(403, "Bag belongs to a different account")
    return change_cart(db, customer.id, data)


@router.post('/recover', response_model=CartOutput, dependencies=[Depends(require_same_origin)])
def recover(data: CartRecoveryInput, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return recover_cart(db, customer.id, data)

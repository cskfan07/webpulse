from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database.session import get_session
from app.modules.accounts.router import current_customer, require_same_origin
from app.modules.users.models import Customer
from .schemas import CheckoutInput, OrderOutput
from .service import checkout, list_orders

router = APIRouter(prefix='/api/orders', tags=['orders'])


@router.get('', response_model=list[OrderOutput])
def orders(customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return list_orders(db, customer.id)


@router.post('', response_model=OrderOutput, dependencies=[Depends(require_same_origin)])
def place_order(data: CheckoutInput, customer: Customer = Depends(current_customer), db: Session = Depends(get_session)):
    return checkout(db, customer.id, data)

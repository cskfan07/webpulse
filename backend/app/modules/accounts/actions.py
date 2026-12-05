"""Bounded account intents: authenticated replay, no client-side credentials."""
from hashlib import sha256
from typing import Annotated, Literal, Union
from uuid import UUID
from fastapi import HTTPException
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy.orm import Session
from app.modules.cart.service import lock_customer
from app.modules.users.models import Customer
from .models import AccountActionReceipt, CustomerAddress
from .schemas import AddressInput, AddressOutput, CustomerOutput, ProfileInput
from .service import list_addresses


class ProfileAction(ProfileInput):
    kind: Literal['profile']
    expected_name: str = Field(min_length=1, max_length=120)


class AddAddressAction(BaseModel):
    kind: Literal['add_address']
    address: AddressInput


class RemoveAddressAction(BaseModel):
    kind: Literal['remove_address']
    address_id: int = Field(gt=0)
    expected_address: AddressInput


class AccountAction(BaseModel):
    model_config = ConfigDict(extra='forbid')
    customer_id: int = Field(gt=0)
    operation_id: UUID
    action: Annotated[Union[ProfileAction, AddAddressAction, RemoveAddressAction], Field(discriminator='kind')]


def apply_action(db: Session, customer_id: int, data: AccountAction) -> dict:
    if data.customer_id != customer_id:
        raise HTTPException(403, 'Account changed. Sign in again.')
    lock_customer(db, customer_id)
    customer = db.get(Customer, customer_id, populate_existing=True)
    key = (customer_id, str(data.operation_id))
    fingerprint = sha256(data.model_dump_json().encode()).hexdigest()
    receipt = db.get(AccountActionReceipt, key)
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, 'Operation already used. Review your changes.')
    else:
        action = data.action
        if isinstance(action, ProfileAction):
            if customer.display_name not in (action.expected_name, action.display_name):
                raise HTTPException(409, 'Profile changed on another device. Review your changes.')
            customer.display_name = action.display_name
        elif isinstance(action, AddAddressAction):
            # No duplicate identical delivery address, even from a different request ID.
            values = action.address.model_dump()
            addresses = list_addresses(db, customer_id)
            if not any(all(getattr(a, field) == value for field, value in values.items()) for a in addresses):
                if len(addresses) >= 50:
                    raise HTTPException(409, 'Saved address limit reached (50).')
                db.add(CustomerAddress(customer_id=customer_id, **values))
        else:
            address = db.get(CustomerAddress, action.address_id)
            if address is not None:
                if address.customer_id != customer_id:
                    raise HTTPException(404, 'Address not found')
                if any(getattr(address, field) != value for field, value in action.expected_address.model_dump().items()):
                    raise HTTPException(409, 'Address changed. Review your changes.')
                db.delete(address)
        db.add(AccountActionReceipt(customer_id=customer_id, operation_id=key[1], fingerprint=fingerprint))
        db.flush()
    result = {'customer': CustomerOutput.model_validate(customer),
              'addresses': [AddressOutput.model_validate(a) for a in list_addresses(db, customer_id)]}
    db.commit()
    return result

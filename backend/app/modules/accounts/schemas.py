import re
from pydantic import BaseModel, ConfigDict, Field, field_validator


class LoginInput(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)
    bot_token: str | None = Field(default=None, max_length=2048)

    @field_validator('email')
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', value):
            raise ValueError('Enter a valid email address')
        return value


class ProfileInput(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)

    @field_validator('display_name')
    @classmethod
    def clean_name(cls, value: str) -> str:
        if not value.strip():
            raise ValueError('Name is required')
        return value.strip()


class RegisterInput(LoginInput, ProfileInput):
    password: str = Field(min_length=12, max_length=128)


class CustomerOutput(ProfileInput):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str


class AddressInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    recipient: str = Field(min_length=1, max_length=120)
    street: str = Field(min_length=1, max_length=240)
    city: str = Field(min_length=1, max_length=100)
    postal_code: str = Field(min_length=1, max_length=20)


class AddressOutput(AddressInput):
    model_config = ConfigDict(from_attributes=True)
    id: int


class ChallengeOutput(BaseModel):
    challenge_id: str
    purpose: str
    expires_in: int


class VerifyInput(BaseModel):
    challenge_id: str = Field(pattern=r'^[A-Za-z0-9_-]{43}$')
    code: str = Field(pattern=r'^[0-9]{6}$')
    new_password: str | None = Field(default=None, min_length=12, max_length=128)


class ResetInput(BaseModel):
    email: str = Field(max_length=254)
    bot_token: str = Field(max_length=2048)
    normalize_email = field_validator('email')(LoginInput.normalize_email.__func__)

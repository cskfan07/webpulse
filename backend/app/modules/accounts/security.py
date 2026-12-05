import hashlib
import hmac
import os
import secrets

# Scrypt is deliberately expensive; credentials never enter the WebPulse cache.
SCRYPT_N = 2**15


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=8, p=3, maxmem=64*1024*1024)
    return f'scrypt${salt.hex()}${digest.hex()}'


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, salt, expected = encoded.split('$')
        if scheme != 'scrypt':
            return False
        actual = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=SCRYPT_N, r=8, p=3, maxmem=64*1024*1024)
        return hmac.compare_digest(actual, bytes.fromhex(expected))
    except (ValueError, TypeError):
        return False


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


COOKIE_NAME = 'webpulse_session'
SESSION_SECONDS = 8 * 60 * 60


def secure_cookie() -> bool:
    return os.getenv('WEBPULSE_SECURE_COOKIE', 'false').lower() == 'true'

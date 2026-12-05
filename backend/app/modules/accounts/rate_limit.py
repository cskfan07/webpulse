from collections import OrderedDict
from threading import Lock
from time import monotonic
from fastapi import HTTPException

# Development single-process limiter. Use a shared gateway limit in production.
_attempts: OrderedDict[str, tuple[float, int]] = OrderedDict()
_lock = Lock()


def limit_attempts(key: str) -> None:
    now = monotonic()
    with _lock:
        start, count = _attempts.get(key, (now, 0))
        if now - start >= 60:
            start, count = now, 0
        if count >= 20:
            raise HTTPException(429, 'Too many attempts. Try again later.', headers={'Retry-After': '60'})
        _attempts[key] = (start, count + 1)
        _attempts.move_to_end(key)
        if len(_attempts) > 4096:
            _attempts.popitem(last=False)

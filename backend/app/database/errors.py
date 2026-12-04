from fastapi import Request
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError


async def database_unavailable(_request: Request, _error: OperationalError) -> JSONResponse:
    # Never expose connection strings or database internals to API clients.
    return JSONResponse(status_code=503, content={"detail": "Database temporarily unavailable"})

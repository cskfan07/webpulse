import secrets

from fastapi import APIRouter, Response

router = APIRouter(prefix="/api/network", tags=["network"])
BANDWIDTH_PROBE_BYTES = 4 * 1024
# Incompressible, non-sensitive test bytes. Never accept a client-selected size.
BANDWIDTH_PAYLOAD = secrets.token_bytes(BANDWIDTH_PROBE_BYTES)


@router.get("/ping")
def ping() -> Response:
    # Empty response minimizes probe payload; network and HTTP overhead still exist.
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


@router.get("/bandwidth")
def bandwidth() -> Response:
    return Response(
        content=BANDWIDTH_PAYLOAD,
        media_type="application/octet-stream",
        headers={"Cache-Control": "no-store, no-transform"},
    )

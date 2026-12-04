from fastapi import APIRouter, Response

router = APIRouter(prefix="/api/network", tags=["network"])

@router.get("/ping")
def ping() -> Response:
    # Empty response minimizes probe payload; network and HTTP overhead still exist.
    return Response(status_code=204, headers={"Cache-Control": "no-store"})

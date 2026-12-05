"""Opt-in content coding for successful, public product JSON only."""
import gzip
from time import perf_counter
from fastapi import Request, Response
from fastapi.responses import JSONResponse

MIN_PAYLOAD_BYTES = 512
MAX_COMPRESSION_BYTES = 512 * 1024
MIN_SAVINGS_BYTES = 64
GZIP_LEVEL = 3
METRIC_HEADERS = ["Content-Encoding", "Content-Length", "X-WebPulse-Raw-Bytes",
                  "X-WebPulse-Encoded-Bytes", "X-WebPulse-Compression-Ms"]


def accepts_gzip(header: str) -> bool:
    qualities = {}
    for item in header.split(','):
        coding, *params = item.lower().split(';')
        coding = coding.strip()
        quality = 1.0
        for param in params:
            key, _, value = param.strip().partition('=')
            if key.strip() == 'q':
                try:
                    quality = float(value)
                except ValueError:
                    quality = 0.0
        qualities[coding] = quality if 0 <= quality <= 1 else 0.0
    return qualities.get('gzip', qualities.get('*', 0.0)) > 0


def public_json(request: Request, content) -> Response:
    # Use the same compact JSON serialization as the normal response. No schema changes.
    raw = JSONResponse(content).body
    encoded = raw
    elapsed_ms = 0.0
    compressed = False
    if (request.query_params.get('wp_encoding') == 'gzip'
            and MIN_PAYLOAD_BYTES <= len(raw) <= MAX_COMPRESSION_BYTES
            and accepts_gzip(request.headers.get('accept-encoding', ''))):
        start = perf_counter()
        candidate = gzip.compress(raw, compresslevel=GZIP_LEVEL, mtime=0)
        elapsed_ms = (perf_counter() - start) * 1000
        if len(raw) - len(candidate) >= MIN_SAVINGS_BYTES and len(candidate) * 10 <= len(raw) * 9:
            encoded = candidate
            compressed = True
    headers = {
        'Cache-Control': 'no-cache, no-transform',
        'Vary': 'Accept-Encoding',
        'X-WebPulse-Raw-Bytes': str(len(raw)),
        'X-WebPulse-Encoded-Bytes': str(len(encoded)),
        'X-WebPulse-Compression-Ms': f'{elapsed_ms:.6f}',
    }
    if compressed:
        headers['Content-Encoding'] = 'gzip'
    return Response(encoded, media_type='application/json', headers=headers)

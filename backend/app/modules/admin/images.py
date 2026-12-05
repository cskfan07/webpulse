"""Decode and re-encode bounded raster uploads; never publish the input file."""
from io import BytesIO
from pathlib import Path
from uuid import uuid4
from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi import HTTPException
from app.core.config import MEDIA_DIR
from app.core.media_storage import storage_mode, publish_cloud

MAX_INPUT = 5 * 1024 * 1024
MAX_PIXELS = 16_000_000


def encode_variant(image: Image.Image, max_edge: int, max_bytes: int, qualities: tuple[int, ...]):
    variant = image.copy()
    variant.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
    for quality in qualities:
        stream = BytesIO()
        variant.save(stream, 'WEBP', quality=quality, method=4)
        data = stream.getvalue()
        if len(data) <= max_bytes:
            return data, variant.size
    raise HTTPException(422, 'Image is too complex for the media size budget. Try a smaller image.')


def prepare_view(data: bytes, view_id: str, label: str):
    if not data or len(data) > MAX_INPUT:
        raise HTTPException(413, 'Each image must be between 1 byte and 5 MiB.')
    try:
        with Image.open(BytesIO(data)) as original:
            if original.format not in ('JPEG', 'PNG', 'WEBP', 'BMP', 'TIFF', 'GIF') or getattr(original, 'n_frames', 1) != 1:
                raise HTTPException(422, 'Use a static JPEG, PNG, WebP, BMP, TIFF or GIF. Animated GIF belongs in the video gallery.')
            if original.width * original.height > MAX_PIXELS:
                raise HTTPException(422, 'Image exceeds 16 megapixels.')
            original.load()
            image = ImageOps.exif_transpose(original).convert('RGBA')
            # New RGB pixels strip metadata and flatten transparency on a neutral background.
            rgb = Image.new('RGB', image.size, '#f5f4ef')
            rgb.paste(image, mask=image.getchannel('A'))
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError):
        raise HTTPException(422, 'Invalid or unsupported image.') from None
    view = {'id': view_id, 'label': label}
    files = []
    stem = f'upload-{uuid4().hex}'
    for quality, edge, maximum, levels in [('high', 960, 256*1024, (85, 75, 65, 50, 35, 20)),
                                          ('low', 240, 32*1024, (60, 45, 30, 15))]:
        body, (width, height) = encode_variant(rgb, edge, maximum, levels)
        name = f'{stem}-{quality}.webp'
        view[quality] = {'path': f'/media/{name}', 'width': width, 'height': height,
                         'bytes': len(body), 'mime_type': 'image/webp'}
        files.append((name, body))
    return view, files


def write_assets(files: list, written: list[Path]) -> None:
    if files and storage_mode() == "b2":
        publish_cloud(files)
        return
    for name, body in files:
        path = MEDIA_DIR / name
        with path.open('xb') as stream:
            written.append(path)
            stream.write(body)

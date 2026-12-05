"""Read the generated manifest without opening images on each API request."""
import json
from pathlib import Path
from .schemas import MediaView

_MANIFEST = json.loads(Path(__file__).with_name('media_manifest.json').read_text(encoding='utf-8'))


def product_media(product_id: str, high_path: str, low_path: str) -> list[MediaView]:
    views = _MANIFEST.get(product_id, [])
    # Do not return stale metadata if an administrator changes the primary media.
    if not views or views[0]['high']['path'] != high_path or views[0]['low']['path'] != low_path:
        return []
    return [MediaView.model_validate(view) for view in views]

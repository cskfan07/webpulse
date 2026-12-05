"""Generate reproducible detail crops and a measured media manifest (Pillow required)."""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT / 'backend/media'
MANIFEST = ROOT / 'backend/app/modules/products/media_manifest.json'


def describe(path: Path) -> dict:
    with Image.open(path) as image:
        width, height = image.size
    return {'path': f'/media/{path.name}', 'width': width, 'height': height,
            'bytes': path.stat().st_size, 'mime_type': 'image/webp'}


def main() -> None:
    manifest = {}
    for source in sorted(MEDIA.glob('*-high.webp')):
        product_id = source.stem.removesuffix('-high')
        if product_id.endswith('-detail'):
            continue
        low = MEDIA / f'{product_id}-low.webp'
        if not low.is_file():
            continue
        # A close-up of the same illustration, not a fabricated second camera angle.
        with Image.open(source) as image:
            width, height = image.size
            crop = image.crop((width // 5, height // 5, width * 4 // 5, height * 4 // 5))
            for quality, size, compression in [('high', (720, 450), 83), ('low', (180, 112), 48)]:
                crop.resize(size, Image.Resampling.LANCZOS).save(
                    MEDIA / f'{product_id}-detail-{quality}.webp', quality=compression)
        manifest[product_id] = [
            {'id': 'overview', 'label': 'Overview', 'high': describe(source), 'low': describe(low)},
            {'id': 'detail', 'label': 'Detail crop',
             'high': describe(MEDIA / f'{product_id}-detail-high.webp'),
             'low': describe(MEDIA / f'{product_id}-detail-low.webp')},
        ]
    MANIFEST.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()

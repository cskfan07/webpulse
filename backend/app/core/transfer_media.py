"""Copy existing public media to B2 without changing database records or deleting files.
Run from backend: python -m app.core.transfer_media [--apply|--verify].
Keep the backend stopped and do not upload concurrently during transfer.
"""
import argparse
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import MEDIA_DIR
from app.core.media_storage import KEY, MAX_OBJECT, MissingMedia, StorageUnavailable, cloud_storage
from app.database.session import database_url, engine_for
from app.modules.products.models import ProductRecord, ProductPresentation


def paths_in(value):
    if isinstance(value, str) and value.startswith('/media/'):
        yield value.removeprefix('/media/')
    elif isinstance(value, dict):
        for item in value.values():
            yield from paths_in(item)
    elif isinstance(value, list):
        for item in value:
            yield from paths_in(item)


def inventory(root):
    files = {}
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise ValueError('Symlinks are not allowed in the media transfer.')
        if not path.is_file():
            continue
        key = path.relative_to(root).as_posix()
        if not KEY.fullmatch(key):
            raise ValueError(f'Unsupported media file: {key}')
        if not 0 < path.stat().st_size <= MAX_OBJECT:
            raise ValueError(f'Invalid media file size: {key}')
        files[key] = path
    if not files:
        raise ValueError('Media directory is empty.')
    return files


def required_media():
    engine = engine_for(database_url())
    if engine.dialect.name != 'postgresql':
        raise ValueError('Connect the migrated Neon PostgreSQL database before transferring media.')
    with Session(engine) as db:
        refs = set()
        for high, low in db.execute(select(ProductRecord.high_image, ProductRecord.low_image)):
            if not all(isinstance(path, str) and path.startswith('/media/') for path in (high, low)):
                raise ValueError('Product contains an unsupported media reference.')
            refs.update(paths_in([high, low]))
        for gallery, video in db.execute(select(ProductPresentation.media, ProductPresentation.video)):
            refs.update(paths_in([gallery, video]))
    manifest = MEDIA_DIR.parent / 'app/modules/products/media_manifest.json'
    refs.update(paths_in(json.loads(manifest.read_text(encoding='utf-8'))))
    return refs


def transfer(files, store, apply=False, progress=print):
    copied = reused = 0
    for index, (key, path) in enumerate(files.items(), 1):
        body = path.read_bytes()
        try:
            existing, _, _ = store.read(key)
        except MissingMedia:
            if not apply:
                raise ValueError(f'Cloud object missing: {key}') from None
            store.put(key, body)
            existing, _, _ = store.read(key)
            if existing != body:
                raise ValueError(f'Uploaded bytes failed verification: {key}')
            copied += 1
        else:
            if existing != body:
                raise ValueError(f'Cloud object differs; refusing to overwrite: {key}')
            reused += 1
        if index % 25 == 0 or index == len(files):
            progress(f'Verified {index}/{len(files)} objects')
    return copied, reused


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--apply', action='store_true')
    mode.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    try:
        files = inventory(MEDIA_DIR)
        missing = required_media() - files.keys()
        if missing:
            raise ValueError('Database or bundled gallery references missing locally:\n' + '\n'.join(sorted(missing)))
        store = cloud_storage()
        print(f'Local media: {len(files)} files, {sum(p.stat().st_size for p in files.values()):,} bytes')
        if not args.apply and not args.verify:
            # Read-only bucket access check (no secrets or object contents printed).
            store._call('list_objects_v2', MaxKeys=1)
            print('DRY RUN PASSED. Local references present; bucket reachable. No objects written.')
            return
        copied, reused = transfer(files, store, apply=args.apply)
        print(f'MEDIA VERIFIED. Uploaded: {copied}; existing identical: {reused}; total: {len(files)}.')
    except (StorageUnavailable, MissingMedia, ValueError, OSError) as exc:
        print(f'Transfer stopped: {exc or "cloud media unavailable"}')
        raise SystemExit(1) from None
    except Exception:
        # Database/SDK diagnostics may include connection credentials.
        print('Transfer stopped: database or storage connection failed. Check configuration without sharing credentials.')
        raise SystemExit(1) from None


if __name__ == '__main__':
    main()

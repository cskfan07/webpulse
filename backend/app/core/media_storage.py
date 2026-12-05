"""Private B2 bucket, public bounded media proxy; no browser storage credentials."""
import hashlib
import os
import re
from functools import lru_cache
from urllib.parse import urlsplit

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool
from starlette.responses import Response
from starlette.staticfiles import StaticFiles

MAX_OBJECT = 1024 * 1024
KEY = re.compile(r'(?:[A-Za-z0-9_-]+-(?:high|low)\.webp|video/[A-Za-z0-9_-]+/(?:high|low)/(?:init\.mp4|seg-[0-9]{2}\.m4s))\Z')


def storage_mode():
    mode = os.getenv('WEBPULSE_MEDIA_STORAGE', 'local').strip().lower()
    if mode not in ('local', 'b2'):
        raise RuntimeError('Invalid WEBPULSE_MEDIA_STORAGE; use local or b2.')
    return mode


def mime_for(key):
    if not KEY.fullmatch(key):
        raise ValueError('Unsupported media path')
    return 'image/webp' if key.endswith('.webp') else 'video/mp4'


class MissingMedia(Exception):
    pass


class StorageUnavailable(Exception):
    pass


@lru_cache(maxsize=1)
def b2_client(endpoint, key_id, secret):
    import boto3
    from botocore.config import Config
    region = urlsplit(endpoint).hostname.split('.')[1]
    return boto3.client('s3', endpoint_url=endpoint, region_name=region,
        aws_access_key_id=key_id, aws_secret_access_key=secret,
        config=Config(signature_version='s3v4', connect_timeout=5, read_timeout=15,
            retries={'total_max_attempts': 2, 'mode': 'standard'},
            s3={'addressing_style': 'path'}, request_checksum_calculation='when_required',
            response_checksum_validation='when_required'))


class B2Media:
    def __init__(self, client, bucket):
        self.client, self.bucket = client, bucket

    def _call(self, method, **kwargs):
        from botocore.exceptions import BotoCoreError, ClientError
        try:
            return getattr(self.client, method)(Bucket=self.bucket, **kwargs)
        except ClientError as exc:
            if method in ('get_object', 'head_object') and exc.response.get('Error', {}).get('Code') in ('NoSuchKey', 'NotFound', '404'):
                raise MissingMedia() from None
            raise StorageUnavailable('Cloud media operation failed.') from None
        except BotoCoreError:
            raise StorageUnavailable('Cloud media operation failed.') from None

    def read(self, key, head=False):
        mime_for(key)
        result = self._call('head_object' if head else 'get_object', Key=key)
        stream = result.get('Body')
        try:
            length = result['ContentLength']
            if not 0 < length <= MAX_OBJECT:
                raise StorageUnavailable('Invalid cloud media size.')
            body = b'' if head else stream.read(MAX_OBJECT + 1)
            if not head and len(body) != length:
                raise StorageUnavailable('Incomplete cloud media response.')
            return body, length, result.get('ETag', '')
        except Exception:
            raise StorageUnavailable('Cloud media read failed.') from None
        finally:
            if stream is not None:
                stream.close()

    def put(self, key, body):
        mime = mime_for(key)
        if not 0 < len(body) <= MAX_OBJECT:
            raise StorageUnavailable('Invalid media size.')
        self._call('put_object', Key=key, Body=body, ContentType=mime,
                   Metadata={'sha256': hashlib.sha256(body).hexdigest()})


def cloud_storage():
    names = ('WEBPULSE_B2_ENDPOINT', 'WEBPULSE_B2_KEY_ID', 'WEBPULSE_B2_APPLICATION_KEY', 'WEBPULSE_B2_BUCKET')
    endpoint, key_id, secret, bucket = (os.getenv(name, '').strip() for name in names)
    endpoint = endpoint.rstrip('/')
    if not all((endpoint, key_id, secret, bucket)) or not re.fullmatch(r'https://s3\.[a-z0-9-]+\.backblazeb2\.com', endpoint):
        raise StorageUnavailable('Configure the B2 endpoint, bucket and application key.')
    return B2Media(b2_client(endpoint, key_id, secret), bucket)


def publish_cloud(files):
    """Publish generated immutable keys before committing their database references."""
    try:
        store = cloud_storage()
        for key, body in files:
            store.put(key, body)
    except StorageUnavailable:
        raise HTTPException(503, 'Cloud media storage unavailable. Product changes were not saved.') from None


class MediaFiles(StaticFiles):
    async def get_response(self, path, scope):
        if storage_mode() == 'local':
            return await super().get_response(path, scope)
        if scope['method'] not in ('GET', 'HEAD'):
            raise HTTPException(405)
        # Only recognized public media keys may reach the private bucket.
        # Windows normalizes separators to backslashes, so normalize only here.
        key = path.replace('\\', '/')
        if not KEY.fullmatch(key):
            raise HTTPException(404)
        try:
            body, length, etag = await run_in_threadpool(
                lambda: cloud_storage().read(key, head=scope['method'] == 'HEAD'))
        except MissingMedia:
            raise HTTPException(404, 'Media not found') from None
        except StorageUnavailable:
            raise HTTPException(503, 'Cloud media unavailable') from None
        headers = {'Content-Length': str(length), 'X-Content-Type-Options': 'nosniff'}
        if etag:
            headers['ETag'] = etag
        # The adaptive player requests whole independent fragments, not byte ranges.
        return Response(body, media_type=mime_for(key), headers=headers)

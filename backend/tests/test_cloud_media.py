from io import BytesIO

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from app.core import media_storage as media
from app.core.transfer_media import inventory, transfer
from app.main import app
from app.modules.admin import images, videos


class FakeS3:
    def __init__(self):
        self.files = {}
        self.fail = False
        self.closed = []

    def put_object(self, Bucket, Key, Body, **kwargs):
        if self.fail:
            raise ClientError({'Error': {'Code': 'AccessDenied'}}, 'PutObject')
        self.files[Key] = Body
        return {}

    def get_object(self, Bucket, Key):
        if Key not in self.files:
            raise ClientError({'Error': {'Code': 'NoSuchKey'}}, 'GetObject')
        body = BytesIO(self.files[Key]); self.closed.append(body)
        return {'Body': body, 'ContentLength': len(self.files[Key]), 'ETag': '"test"'}

    def head_object(self, Bucket, Key):
        if Key not in self.files:
            raise ClientError({'Error': {'Code': '404'}}, 'HeadObject')
        return {'ContentLength': len(self.files[Key]), 'ETag': '"test"'}


@pytest.fixture
def cloud(monkeypatch):
    s3 = FakeS3()
    store = media.B2Media(s3, 'test-bucket')
    monkeypatch.setenv('WEBPULSE_MEDIA_STORAGE', 'b2')
    monkeypatch.setattr(media, 'cloud_storage', lambda: store)
    return s3, store


def test_cloud_proxy_preserves_paths_and_bytes(cloud):
    s3, store = cloud
    key = 'video/upload-test/high/seg-01.m4s'
    store.put(key, b'fragment')
    store.put('laptop-high.webp', b'image')
    with TestClient(app) as client:
        res = client.get('/media/'+key, headers={'Origin':'http://localhost:5173'})
        assert res.status_code == 200 and res.content == b'fragment'
        assert res.headers['content-type'] == 'video/mp4'
        assert res.headers['access-control-allow-origin'] == 'http://localhost:5173'
        assert res.headers['timing-allow-origin'] == 'http://localhost:5173'
        assert 'set-cookie' not in res.headers
        assert client.head('/media/'+key).headers['content-length'] == '8'
        assert client.get('/media/laptop-high.webp').content == b'image'
        assert client.get('/media/missing-high.webp').status_code == 404
        assert client.get('/media/private.txt').status_code == 404
        s3.files[key] = b'x'*(media.MAX_OBJECT+1)
        assert client.get('/media/'+key).status_code == 503
    assert all(stream.closed for stream in s3.closed)


def test_transfer_resume_and_collision(cloud, tmp_path):
    s3, store = cloud
    tmp_path = tmp_path/'media'; tmp_path.mkdir()
    (tmp_path/'laptop-high.webp').write_bytes(b'one')
    folder = tmp_path/'video'/'laptop'/'high'; folder.mkdir(parents=True)
    (folder/'init.mp4').write_bytes(b'two')
    files = inventory(tmp_path)
    assert transfer(files, store, apply=True) == (2, 0)
    assert transfer(files, store, apply=True) == (0, 2)
    assert transfer(files, store) == (0, 2)
    s3.files['laptop-high.webp'] = b'different'
    with pytest.raises(ValueError, match='refusing to overwrite'):
        transfer(files, store, apply=True)
    assert s3.files['laptop-high.webp'] == b'different'


def test_image_publish_uses_cloud_not_local(cloud, tmp_path, monkeypatch):
    s3, store = cloud
    tmp_path = tmp_path/'media'; tmp_path.mkdir()
    monkeypatch.setattr(images, 'MEDIA_DIR', tmp_path)
    written = []
    images.write_assets([('upload-test-high.webp', b'high'), ('upload-test-low.webp', b'low')], written)
    assert s3.files['upload-test-low.webp'] == b'low'
    assert not written and not list(tmp_path.iterdir())
    s3.fail = True
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        images.write_assets([('upload-next-high.webp', b'next')], written)
    assert exc.value.status_code == 503


def test_cloud_video_publication_and_failed_rollback(cloud, monkeypatch, tmp_path):
    from sqlalchemy.orm import Session
    from app.database.session import engine_for, database_url
    from app.modules.inventory.models import Inventory
    from app.modules.products.models import ProductPresentation
    from fastapi import HTTPException
    s3, store = cloud
    tmp_path = tmp_path/'media'; tmp_path.mkdir()
    monkeypatch.setattr(videos, 'MEDIA_DIR', tmp_path)
    def encode(source, out, token):
        folder = out/'high'; folder.mkdir(parents=True)
        (folder/'init.mp4').write_bytes(b'init')
        (folder/'seg-01.m4s').write_bytes(b'fragment')
        return {'high':{'init':{'path':f'/media/video/{token}/high/init.mp4'}}}
    monkeypatch.setattr(videos, 'prepare_video', encode)
    with Session(engine_for(database_url())) as db:
        s3.fail = True
        with pytest.raises(HTTPException) as exc:
            videos.save_video(db, 'laptop', 1, 'append', BytesIO(b'input'), lambda: None)
        assert exc.value.status_code == 503
        assert db.get(Inventory,'laptop').version == 1
        assert db.get(ProductPresentation,'laptop') is None
        assert not videos.encoder_busy()
        s3.fail = False
        videos.save_video(db, 'laptop', 1, 'append', BytesIO(b'input'), lambda: None)
        assert db.get(Inventory,'laptop').version == 2
        path = db.get(ProductPresentation,'laptop').video[0]['high']['init']['path']
        assert s3.files[path.removeprefix('/media/')] == b'init'
        assert not list(tmp_path.iterdir())

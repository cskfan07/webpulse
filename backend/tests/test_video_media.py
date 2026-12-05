from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app
from app.core.config import MEDIA_DIR


def test_bundled_video_fragments_are_served_as_public_resources():
    client = TestClient(app)
    for product in ('laptop', 'headphones', 'monitor', 'keyboard'):
        for quality in ('high', 'low'):
            for name in ('init.mp4', 'seg-01.m4s', 'seg-18.m4s'):
                path = Path('video') / product / quality / name
                response = client.get('/media/' + path.as_posix(), headers={'Origin':'http://localhost:5173'})
                assert response.status_code == 200
                assert response.content == (MEDIA_DIR / path).read_bytes()
                assert response.headers['access-control-allow-origin'] == 'http://localhost:5173'
                assert 'set-cookie' not in response.headers

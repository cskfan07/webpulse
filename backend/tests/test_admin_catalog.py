from io import BytesIO
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.main import app
from app.database.session import engine_for
from app.modules.accounts.security import hash_password
from app.modules.admin import images
from app.modules.admin.auth import COOKIE
from app.modules.admin.models import AdminSession
from app.modules.inventory.models import Inventory

PASSWORD = 'Strong-test-password-123'
ORIGIN = {'Origin': 'http://testserver'}


@pytest.fixture(scope='module')
def password_hash():
    return hash_password(PASSWORD)


@pytest.fixture
def operator(monkeypatch, tmp_path, password_hash):
    monkeypatch.setenv('WEBPULSE_ADMIN_PASSWORD_HASH', password_hash)
    monkeypatch.setenv('WEBPULSE_ADMIN_ORIGIN', 'http://testserver')
    monkeypatch.setenv('WEBPULSE_SECURE_COOKIE', 'false')
    media = tmp_path / 'uploads'
    media.mkdir()
    monkeypatch.setattr(images, 'MEDIA_DIR', media)
    mounted = next(route.app for route in app.routes if getattr(route, 'path', '') == '/media')
    monkeypatch.setattr(mounted, 'directory', media)
    monkeypatch.setattr(mounted, 'all_directories', [media])
    with TestClient(app, follow_redirects=False) as client:
        yield client, media


def login(client):
    response = client.post('/admin/login', data={'password': PASSWORD}, headers=ORIGIN)
    assert response.status_code == 303, response.text
    return response


def png():
    buffer = BytesIO()
    Image.new('RGB', (1200, 800), '#adccca').save(buffer, 'PNG')
    return buffer.getvalue()


def fields(**overrides):
    return dict(name='Test uploaded laptop', category_id='laptops', description='Upload test', price_inr='24999',
                stock='12', active='1', specifications='RAM: 16 GB\nStorage: 512 GB') | overrides


def upload(client, data=None, body=None, product='new', detail=True):
    files = {'primary': ('../../input.png', png() if body is None else body, 'image/png')}
    if detail:
        files['detail'] = ('detail.png', png(), 'image/png')
    return client.post(f'/admin/products/{product}', data=data or fields(), files=files, headers=ORIGIN)


def uploaded(client):
    return next(item for item in client.get('/api/products').json() if item['name']=='Test uploaded laptop')


def test_disabled_by_default(monkeypatch):
    monkeypatch.delenv('WEBPULSE_ADMIN_PASSWORD_HASH', raising=False)
    with TestClient(app) as client:
        response = client.get('/admin')
        assert response.status_code == 404
        assert response.headers['cache-control']=='no-store'


def test_login_separate_session_and_logout(operator, isolated_database):
    client, _ = operator
    assert client.get('/admin').status_code == 303
    assert client.get('/admin/products/new').status_code == 401
    assert client.post('/admin/login', data={'password': PASSWORD}).status_code == 403
    assert client.post('/admin/login', data={'password': 'wrong-password'}, headers=ORIGIN).status_code == 401
    response = login(client)
    cookie = response.headers['set-cookie'].lower()
    assert all(fragment in cookie for fragment in ('httponly', 'samesite=strict', 'path=/admin'))
    assert client.get('/api/account/me').status_code == 401
    response = client.get('/admin')
    assert response.status_code == 200
    assert response.headers['cache-control'] == 'no-store'
    assert "frame-ancestors 'none'" in response.headers['content-security-policy']
    token = client.cookies.get(COOKIE)
    with Session(engine_for(isolated_database)) as db:
        rows = list(db.scalars(select(AdminSession)))
        assert len(rows)==1 and rows[0].token_hash != token
    assert client.post('/admin/logout', headers=ORIGIN).status_code == 303
    client.cookies.set(COOKIE, token, path='/admin')
    assert client.get('/admin/products/new').status_code == 401


def test_upload_variants_public_metadata_and_specs(operator):
    client, media = operator
    assert upload(client).status_code == 401
    login(client)
    response = upload(client)
    assert response.status_code == 303, response.text
    product = uploaded(client)
    details = client.get('/api/products/'+product['id']).json()
    assert details['specifications'] == [{'label':'RAM','value':'16 GB'},{'label':'Storage','value':'512 GB'}]
    assert len(details['media'])==2 and product['preview_media']==details['media'][1]['low']
    assert len(list(media.iterdir()))==4
    for view in details['media']:
        for quality, limit in [('high',960),('low',240)]:
            variant=view[quality]
            response=client.get(variant['path'])
            assert response.status_code==200 and response.headers['content-type']=='image/webp'
            assert len(response.content)==variant['bytes']
            with Image.open(BytesIO(response.content)) as im:
                assert im.format=='WEBP' and im.size==(variant['width'],variant['height']) and max(im.size)<=limit
                assert 'exif' not in im.info


def test_invalid_upload_does_not_publish(operator):
    client, media = operator
    login(client)
    assert upload(client, body=b'<svg onload="alert(1)"></svg>').status_code == 422
    assert upload(client, body=b'x'*(images.MAX_INPUT+1)).status_code == 413
    assert len(client.get('/api/products').json())==4
    assert not list(media.iterdir())
    response = client.post('/admin/products/new', data=fields(), files={'primary':('a.png',png(),'image/png')}, headers={'Origin':'https://evil.test'})
    assert response.status_code==403


def test_stock_version_and_hidden_preserve_assets(operator, isolated_database):
    client, media = operator
    login(client)
    assert upload(client).status_code==303
    product=uploaded(client); ident=product['id']; old=product['high_image']
    # Simulate checkout modifying stock and version after the operator opens a form.
    with Session(engine_for(isolated_database)) as db:
        inventory=db.get(Inventory, ident); inventory.stock-=1; inventory.version+=1; db.commit()
    # Real browser empty file parts carry a filename=""; HTTPX may omit it, so no upload field is necessary.
    def edit_no_image(**overrides):
        data=fields(**overrides)
        return client.post('/admin/products/'+ident, files=[(k,(None,v)) for k,v in data.items()], headers=ORIGIN)
    assert edit_no_image(version='1', stock='30').status_code==409
    assert edit_no_image(version='2', stock='20', price_inr='25999').status_code==303
    assert uploaded(client)['high_image']==old and uploaded(client)['price_inr']==25999
    assert edit_no_image(version='3', active='0').status_code==303
    assert client.get('/api/products/'+ident).status_code==404
    assert len(list(media.iterdir()))==4
    assert client.get('/admin').status_code==200


def test_category_and_credential_rotation(operator, monkeypatch):
    client, _ = operator
    login(client)
    assert client.post('/admin/categories', data={'name':'Test category'}, headers=ORIGIN).status_code==303
    assert client.post('/admin/categories', data={'name':'Test category'}, headers=ORIGIN).status_code==409
    assert any(item['name']=='Test category' for item in client.get('/api/categories').json())
    monkeypatch.setenv('WEBPULSE_ADMIN_PASSWORD_HASH', hash_password('New-strong-password-456'))
    assert client.get('/admin/products/new').status_code==401


def test_admin_native_form_origin_policy(operator):
    client, _ = operator
    response = client.get('/admin/login')
    assert response.status_code == 200
    assert response.headers['referrer-policy'] == 'same-origin'
    for origin in (None, 'null', 'https://evil.test', 'http://localhost:8000'):
        headers = {} if origin is None else {'Origin': origin}
        denied = client.post('/admin/login', data={'password': PASSWORD}, headers=headers)
        assert denied.status_code == 403
    assert login(client).status_code == 303
    assert client.get('/admin').headers['referrer-policy'] == 'same-origin'
    assert client.get('/admin/products/new').headers['referrer-policy'] == 'same-origin'
    assert client.post('/admin/logout', headers={'Origin': 'null'}).status_code == 403
    assert client.post('/admin/logout', headers=ORIGIN).status_code == 303


def test_adaptive_video_upload_lifecycle(operator, monkeypatch, tmp_path):
    import shutil
    import subprocess
    from app.modules.admin import videos
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'):
        pytest.skip('FFmpeg and FFprobe required for actual encoding test')
    client, media = operator
    monkeypatch.setattr(videos, 'MEDIA_DIR', media)
    source = tmp_path/'clip.mp4'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x240:rate=15','-t','3','-c:v','libx264','-threads','2',str(source)],check=True)
    body=source.read_bytes()
    def video(product, version, content=body, action='upload', headers=ORIGIN):
        parts=[('version',(None,str(version))),('action',(None,action))]
        if content is not None:
            parts.append(('video',('../../clip.mp4',content,'video/mp4')))
        return client.post(f'/admin/products/{product}/video',files=parts,headers=headers)
    assert video('laptop',1).status_code==401
    login(client)
    assert upload(client).status_code==303
    ident=uploaded(client)['id']
    details=lambda: client.get('/api/products/'+ident).json()
    assert details()['video'] is None and not details()['video_disabled']
    assert 'Upload / replace video' in client.get('/admin/products/'+ident).text
    assert video(ident,1,headers={'Origin':'https://evil.test'}).status_code==403
    assert video(ident,1,b'not a video').status_code==422
    assert not (media/'video').exists()
    response=video(ident,1)
    assert response.status_code==303, response.text
    manifest=details()['video']
    assert manifest['duration']==4 and manifest['segmentSeconds']==2 and not manifest['illustration']
    assert 'video' not in uploaded(client)
    assert manifest['high']['mime']==manifest['low']['mime']=='video/mp4; codecs="avc1.42c01f"'
    for quality in ('high','low'):
        r=manifest[quality]
        assert len(r['segments'])==2
        for asset in [r['init'],*r['segments']]:
            result=client.get(asset['path'])
            assert result.status_code==200 and len(result.content)==asset['bytes']
            assert asset['bytes']<=1024*1024
    assert not list(media.rglob('*.mpd')) and not list(media.rglob('source.mp4'))
    assert video(ident,1,None,'remove').status_code==409
    assert upload(client, data=fields(version='2',price_inr='25999'),product=ident).status_code==303
    assert details()['video']==manifest
    assert video(ident,3).status_code==303
    replacement=details()['video']
    assert replacement['high']['init']['path']!=manifest['high']['init']['path']
    assert video(ident,4,None,'remove').status_code==303
    assert details()['video'] is None and details()['video_disabled']
    assert client.get(manifest['high']['init']['path']).status_code==200  # old playback URLs intentionally retained


def test_video_upload_limits_and_unavailable_encoder(operator, monkeypatch):
    from app.modules.admin import videos
    client, media=operator
    monkeypatch.setattr(videos,'MEDIA_DIR',media)
    login(client)
    assert upload(client).status_code==303
    ident=uploaded(client)['id']
    endpoint=f'/admin/products/{ident}/video'
    data={'version':'1','action':'upload'}
    assert client.post(endpoint,data=data,files={'video':('clip.mp4',b'x'*(videos.MAX_VIDEO_INPUT+1),'video/mp4')},headers=ORIGIN).status_code==413
    def missing(*args, **kwargs):
        raise FileNotFoundError()
    monkeypatch.setattr(videos.subprocess,'run',missing)
    assert client.post(endpoint,data=data,files={'video':('clip.mp4',b'\0\0\0\x18ftypisom','video/mp4')},headers=ORIGIN).status_code==503
    assert not (media/'video').exists()


def test_multiple_images_cover_remove_and_atomic_validation(operator):
    client, media=operator
    login(client)
    assert upload(client).status_code==303
    ident=uploaded(client)['id']
    url=f'/admin/products/{ident}/gallery'
    def change(version, action, bodies=(), index=0, headers=ORIGIN):
        parts=[('version',(None,str(version))),('action',(None,action)),('index',(None,str(index)))]
        parts += [('images',(f'{i}.bmp',body,'image/bmp')) for i,body in enumerate(bodies)]
        return client.post(url,files=parts,headers=headers)
    buf=BytesIO(); Image.new('RGB',(320,200),'blue').save(buf,'BMP')
    assert change(1,'append',[buf.getvalue(),b'invalid']).status_code==422
    assert len(list(media.iterdir()))==4
    assert change(1,'append',[buf.getvalue(),png()],headers={'Origin':'null'}).status_code==403
    assert change(1,'append',[buf.getvalue(),png()]).status_code==303
    detail=lambda:client.get('/api/products/'+ident).json()
    views=detail()['media']; assert len(views)==4 and len(list(media.iterdir()))==8
    assert change(1,'remove',index=2).status_code==409
    assert change(2,'cover',index=2).status_code==303
    assert detail()['high_image']==views[2]['high']['path']
    assert change(3,'remove',index=0).status_code==422
    assert change(3,'remove',index=3).status_code==303
    assert len(detail()['media'])==3
    assert '＋ Add images' in client.get('/admin/products/'+ident).text
    for version in (4,5): assert change(version,'append',[png()]*4).status_code==303
    assert len(detail()['media'])==11
    assert change(6,'append',[png()]*2).status_code==422
    assert len(detail()['media'])==11


def test_vfr_audio_gif_and_mp3_gallery(operator,monkeypatch,tmp_path):
    import shutil,subprocess,json
    from app.modules.admin import videos
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'): pytest.skip('FFmpeg required')
    client, media=operator; monkeypatch.setattr(videos,'MEDIA_DIR',media)
    login(client); assert upload(client).status_code==303
    ident=uploaded(client)['id']; url=f'/admin/products/{ident}/video'
    def change(version,action,source=None,index=0):
        parts=[('version',(None,str(version))),('action',(None,action)),('index',(None,str(index)))]
        if source: parts.append(('video',(source.name,source.read_bytes(),'application/octet-stream')))
        return client.post(url,files=parts,headers=ORIGIN)
    clip=tmp_path/'variable.mp4'
    # Irregular source frame timestamps + MP3 sound inside MP4, non-integer duration.
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=320x240:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-vf',"select='not(mod(n,3))+not(mod(n,7))'",'-fps_mode','vfr','-t','3.2','-c:v','libx264','-threads','2','-c:a','libmp3lame',str(clip)],check=True)
    gif=tmp_path/'animated.gif'
    frames=[Image.new('RGB',(120,80),c) for c in ('red','green','blue')]
    frames[0].save(gif,save_all=True,append_images=frames[1:],duration=[250,700,400],loop=0)
    mp3=tmp_path/'sound.mp3'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=660:sample_rate=44100','-t','2.3','-c:a','libmp3lame',str(mp3)],check=True)
    for version,source in enumerate((clip,gif,mp3),1):
        response=change(version,'append',source)
        assert response.status_code==303,response.text
    detail=lambda:client.get('/api/products/'+ident).json()
    manifests=detail()['videos']; assert len(manifests)==3 and detail()['video']==manifests[0]
    assert [v['duration'] for v in manifests]==[4,2,4]
    for manifest,audio in zip(manifests,(True,False,True)):
        assert ('mp4a.40.2' in manifest['high']['mime'])==audio
        audio_timelines=[]
        for q in ('high','low'):
            track_timing=[]
            r=manifest[q]; assert r['mime']==manifest['high']['mime']
            assert len(r['segments'])==manifest['duration']//2
            for index,asset in enumerate(r['segments']):
                # Every segment starts at a keyframe, carries 30 frames, and is readable
                # with the correct init. Test actual delivered media, not file extensions.
                merged=tmp_path/'verify.mp4'
                merged.write_bytes(client.get(r['init']['path']).content+client.get(asset['path']).content)
                info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_packets','-of','json',str(merged)]))
                packets=info['packets']; assert len(packets)==30 and 'K' in packets[0]['flags']
                assert abs(float(packets[0]['pts_time'])-index*2)<.08
                if audio:
                    audio_info=json.loads(subprocess.check_output(['ffprobe','-v','error','-select_streams','a:0','-show_packets','-show_streams','-of','json',str(merged)]))
                    assert audio_info['streams'][0]['codec_name']=='aac' and audio_info['packets']
                    track_timing.append([(packet['pts'],packet['duration']) for packet in audio_info['packets']])
            audio_timelines.append(track_timing)
        assert audio_timelines[0]==audio_timelines[1]
    assert change(3,'remove',index=1).status_code==409
    assert change(4,'remove',index=1).status_code==303
    assert len(detail()['videos'])==2 and detail()['videos'][1]==manifests[2]
    assert '＋ Add media' in client.get('/admin/products/'+ident).text


@pytest.mark.parametrize('extension,codec', [('webm','libvpx'),('mkv','libx264'),('avi','mpeg4'),('mov','libx264')])
def test_other_video_containers_normalize(tmp_path,extension,codec):
    import shutil,subprocess
    from app.modules.admin.videos import prepare_video
    if not shutil.which('ffmpeg') or not shutil.which('ffprobe'): pytest.skip('FFmpeg required')
    source=tmp_path/f'clip.{extension}'
    subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','testsrc2=size=160x120:rate=12','-t','1.3','-c:v',codec,'-threads','2',str(source)],check=True)
    manifest=prepare_video(source,tmp_path/'encoded','upload-'+'b'*32)
    assert manifest['duration']==2
    assert len(manifest['high']['segments'])==len(manifest['low']['segments'])==1


def test_video_busy_state_and_retry(operator, monkeypatch):
    from app.modules.admin import videos
    from app.modules.admin.pages import MEDIA_FORM_SCRIPT, MEDIA_SCRIPT_HASH
    client, _ = operator
    login(client)
    url = '/admin/products/laptop'
    data = {'version':'1', 'action':'append'}
    files = {'video':('clip.mp4', b'invalid', 'video/mp4')}
    with videos.ENCODER_SLOT:
        page = client.get(url)
        assert 'Refresh status' in page.text
        assert 'value="append" disabled>Add clip' in page.text
        response = client.post(url+'/video', data=data, files=files, headers=ORIGIN)
        assert response.status_code == 409
        assert 'This upload was not accepted' in response.text
        assert f'{url}#media' in response.text
        assert videos.encoder_busy()
    page = client.get(url)
    assert 'Refresh status' not in page.text
    assert 'value="append">Add clip' in page.text
    assert f'<script>{MEDIA_FORM_SCRIPT}</script>' in page.text
    assert f"script-src 'sha256-{MEDIA_SCRIPT_HASH}'" in page.headers['content-security-policy']
    assert 'script-src \'unsafe-inline\'' not in page.headers['content-security-policy']
    response = client.post(url+'/video', data=data, files=files, headers=ORIGIN)
    assert response.status_code == 422
    assert not videos.encoder_busy()
    def should_not_encode(*args):
        pytest.fail('Stale upload must not start encoding')
    monkeypatch.setattr(videos, 'prepare_video', should_not_encode)
    response = client.post(url+'/video', data={**data,'version':'999'}, files=files, headers=ORIGIN)
    assert response.status_code == 409
    assert not videos.encoder_busy()

"""Bounded, operator-only transcoding into immutable adaptive video assets."""
import json
import math
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from threading import Lock
from uuid import uuid4
import struct

from fastapi import HTTPException
from sqlalchemy import select, update
from app.core.config import MEDIA_DIR
from app.core.media_storage import storage_mode, publish_cloud
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord, ProductPresentation

MAX_VIDEO_INPUT = 25 * 1024 * 1024
MAX_VIDEO_REQUEST = MAX_VIDEO_INPUT + 64 * 1024
MAX_VIDEOS = 6
MAX_ASSET = 1024 * 1024
ENCODER_SLOT = Lock()


class EncoderBusy(HTTPException):
    def __init__(self):
        super().__init__(409, "Media processing is in progress. Reopen the product after it finishes.")


def encoder_busy():
    return ENCODER_SLOT.locked()


def execute(args, timeout):
    try:
        return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              timeout=timeout, stdin=subprocess.DEVNULL).stdout
    except FileNotFoundError:
        raise HTTPException(503, 'Install FFmpeg and FFprobe on the server PATH to upload videos.') from None
    except subprocess.TimeoutExpired:
        raise HTTPException(422, 'Video processing timed out. Try a shorter, smaller clip.') from None
    except subprocess.CalledProcessError:
        raise HTTPException(422, 'Cannot decode or encode this media. Try a shorter clip in a supported format.') from None


def input_format(source):
    with source.open('rb') as stream:
        h = stream.read(16)
    if h[4:8] in (b'ftyp', b'moov', b'mdat', b'wide', b'free'): return 'mov'
    if h[:6] in (b'GIF87a', b'GIF89a'): return 'gif'
    if h[:4] == b'\x1a\x45\xdf\xa3': return 'matroska'
    if h[:4] == b'RIFF' and h[8:12] == b'AVI ': return 'avi'
    if h[:3] == b'ID3' or (len(h)>1 and h[0]==255 and h[1]&224==224): return 'mp3'
    raise HTTPException(422, 'Use MP4, MOV, GIF, WebM, MKV, AVI or MP3.')


def split_fragments(source, folder, expected):
    """Split only encoder-generated ISO BMFF boxes; keep one moof+mdat per segment."""
    data = source.read_bytes()
    pos = 0
    init = bytearray()
    fragments = []
    pending = None
    while pos < len(data):
        if len(data)-pos < 8: raise ValueError('truncated box')
        size, kind = struct.unpack_from('>I4s', data, pos)
        if size < 8 or pos+size > len(data): raise ValueError('invalid box')
        box = data[pos:pos+size]; pos += size
        if kind in (b'ftyp', b'moov') and not fragments and pending is None: init.extend(box)
        elif kind == b'moof' and pending is None: pending = box
        elif kind == b'mdat' and pending is not None:
            fragments.append(pending+box); pending = None
        elif kind != b'mfra': raise ValueError('unexpected box')
    if pending is not None or len(fragments)!=expected or not init: raise ValueError('fragment count')
    (folder/'init.mp4').write_bytes(init)
    for index, fragment in enumerate(fragments,1):
        (folder/f'seg-{index:02d}.m4s').write_bytes(fragment)


def prepare_video(source: Path, output: Path, token: str):
    fmt = input_format(source)
    common = ['-protocol_whitelist', 'file,pipe', '-f', fmt]
    if fmt == 'mov': common += ['-enable_drefs', '0']
    if fmt == 'gif': common += ['-ignore_loop', '1']
    try:
        info = json.loads(execute(['ffprobe','-v','error',*common,'-show_streams','-show_format','-of','json',str(source)],15))
        video = next((s for s in info['streams'] if s['codec_type']=='video' and not s.get('disposition',{}).get('attached_pic')),None)
        audio = next((s for s in info['streams'] if s['codec_type']=='audio'),None)
        if video is None and (fmt!='mp3' or audio is None): raise ValueError()
        track = video or audio
        durations = [track.get('duration'), info['format'].get('duration')]
        duration = next(float(d) for d in durations if d not in (None,'N/A'))
        if not math.isfinite(duration) or not 0 < duration <= 60: raise ValueError()
        if video:
            width,height=int(video['width']),int(video['height'])
            if not (0<width<=3840 and 0<height<=3840 and width*height<=3840*2160): raise ValueError()
    except (ValueError, KeyError, TypeError, StopIteration, OverflowError):
        raise HTTPException(422,'Use a decodable clip up to 60 seconds and 8.3 MP.') from None
    seconds = max(2,math.ceil(duration/2)*2)
    manifest = {'duration':seconds,'segmentSeconds':2,'illustration':False}
    # Normalize timestamps and pad/trim to an exact frame count. Both renditions
    # use identical frame/audio timelines; AAC priming adds at most one audio packet.
    for quality,w,h,crf,rate in [('high',1280,720,23,'1800k'),('low',640,360,32,'300k')]:
        folder=output/quality; folder.mkdir(parents=True)
        encoded=folder/'encoded.mp4'
        vf=f'setpts=PTS-STARTPTS,fps=15:start_time=0,scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1,tpad=stop_mode=clone:stop_duration=60,trim=end_frame={seconds*15},setpts=N/(15*TB)'
        args=['ffmpeg','-nostdin','-hide_banner','-loglevel','error','-xerror','-threads','2',*common,'-i',str(source)]
        if video is None:
            args += ['-f','lavfi','-i',f'color=c=0x153b30:s={w}x{h}:r=15:d={seconds}','-map','1:v:0']
        else: args += ['-map',f'0:{video["index"]}']
        if audio:
            args += ['-map',f'0:{audio["index"]}','-af',f'asetpts=PTS-STARTPTS,aresample=48000:async=1:first_pts=0,apad,atrim=duration={seconds}','-c:a','aac','-profile:a','aac_low','-b:a','64k','-ac','2','-ar','48000']
        else: args += ['-an']
        execute([*args,'-t',str(seconds),'-vf',vf,'-filter_threads','2','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-c:v','libx264','-profile:v','baseline','-level:v','3.1','-pix_fmt','yuv420p','-threads','2','-preset','fast','-crf',str(crf),'-maxrate',rate,'-bufsize',rate,'-g','30','-keyint_min','30','-sc_threshold','0','-bf','0','-movflags','+frag_keyframe+empty_moov+default_base_moof','-f','mp4',str(encoded)],120)
        metadata=json.loads(execute(['ffprobe','-v','error','-count_frames','-show_streams','-show_format','-of','json',str(encoded)],30))
        streams=metadata['streams']; v=streams[0]
        if len(streams)!=(2 if audio else 1) or v['codec_name']!='h264' or v['profile']!='Constrained Baseline' or v['level']!=31 or (v['width'],v['height'])!=(w,h) or int(v['nb_read_frames'])!=seconds*15 or abs(float(metadata['format']['duration'])-seconds)>.07 or (audio and (streams[1]['codec_name']!='aac' or streams[1]['profile']!='LC')):
            raise HTTPException(422,'Encoded clip failed playback validation.')
        try: split_fragments(encoded,folder,seconds//2)
        except ValueError: raise HTTPException(422,'Cannot normalize this clip into aligned two-second segments.') from None
        encoded.unlink()
        def asset(path):
            size=path.stat().st_size
            if not 0<size<=MAX_ASSET: raise HTTPException(422,'Encoded video fragment exceeds playback size limit.')
            return {'path':f'/media/video/{token}/{quality}/{path.name}','bytes':size}
        mime='video/mp4; codecs="avc1.42c01f, mp4a.40.2"' if audio else 'video/mp4; codecs="avc1.42c01f"'
        manifest[quality]={'height':h,'mime':mime,'init':asset(folder/'init.mp4'),'segments':[asset(folder/f'seg-{i:02d}.m4s') for i in range(1,seconds//2+1)]}
    return manifest


def save_video(db, product_id, version, action, source_file, reauthorize, index=0):
    # Release the initial session read transaction during potentially slow encoding.
    db.rollback()
    if not ENCODER_SLOT.acquire(blocking=False):
        raise EncoderBusy()
    published = None
    committing = False
    try:
        # Reject stale or full forms before spending CPU on two encodes.
        inventory = db.get(Inventory, product_id)
        if inventory is None or db.get(ProductRecord, product_id) is None:
            raise HTTPException(404, 'Product or inventory not found')
        if inventory.version != version:
            raise HTTPException(409, 'Product or stock changed. Reopen the form before uploading again.')
        if action == 'append':
            existing = db.get(ProductPresentation, product_id)
            raw = existing.video if existing is not None else None
            if isinstance(raw, list) and len(raw) >= MAX_VIDEOS:
                raise HTTPException(422, 'Maximum six uploaded clips per product.')
        db.rollback()
        with TemporaryDirectory(prefix='webpulse-video-') as temporary:
            root = Path(temporary)
            manifest = {}  # Explicit removal suppresses a bundled demo too.
            if action in ('upload', 'append'):
                source = root/'source.bin'
                with source.open('wb') as target:
                    size = 0
                    while chunk := source_file.read(64*1024):
                        size += len(chunk)
                        if size > MAX_VIDEO_INPUT:
                            raise HTTPException(413, 'Video exceeds 25 MiB.')
                        target.write(chunk)
                if not size:
                    raise HTTPException(422, 'Select a video file.')
                token = 'upload-'+uuid4().hex
                manifest = prepare_video(source, root/'encoded', token)
            reauthorize()
            record = db.scalar(select(ProductRecord).where(ProductRecord.id==product_id).with_for_update())
            if record is None:
                raise HTTPException(404, 'Product not found')
            changed = db.execute(update(Inventory).where(Inventory.product_id==product_id, Inventory.version==version).values(version=Inventory.version+1))
            if changed.rowcount != 1:
                raise HTTPException(409, 'Product or stock changed. Reopen the form before uploading again.')
            presentation = db.get(ProductPresentation, product_id)
            if presentation is None:
                presentation = ProductPresentation(product_id=product_id)
                db.add(presentation)
            previous = presentation.video
            collection = list(previous) if isinstance(previous,list) else [previous] if previous else []
            if action == 'append':
                if len(collection) >= MAX_VIDEOS: raise HTTPException(422,'Maximum six uploaded clips per product.')
                collection.append(manifest)
            elif action == 'upload':
                if collection: collection[0] = manifest
                else: collection.append(manifest)
            elif action == 'remove':
                if collection:
                    if not 0 <= index < len(collection): raise HTTPException(422,'Clip not found.')
                    collection.pop(index)
            if action in ('upload', 'append'):
                if storage_mode() == 'b2':
                    publish_cloud((f'video/{token}/{p.relative_to(root / "encoded").as_posix()}', p.read_bytes())
                                  for p in sorted((root/'encoded').rglob('*')) if p.is_file())
                else:
                    destination = MEDIA_DIR/'video'/token
                    destination.mkdir(parents=True, exist_ok=False)
                    published = destination
                    shutil.copytree(root/'encoded', destination, dirs_exist_ok=True)
            presentation.video = collection or {}
            db.flush()
            committing = True
            db.commit()
    except Exception:
        db.rollback()
        if published is not None and not committing:
            shutil.rmtree(published)
        raise
    finally:
        ENCODER_SLOT.release()

import { useEffect, useMemo, useState } from 'react';
import type { EngineSnapshot, ImageQuality } from '@webpulse/core';
import type { ProductDetails } from './product.types';
import { AdaptiveImage } from '../resources/AdaptiveImage';
import { publicMediaManager } from '../resources/publicMediaManager';
import { VideoPlayer } from '../video/ProductVideo';
import { selectImagePath } from './mediaPolicy';
import { adjacentMedia, galleryIndex, galleryMedia } from './galleryMedia';

export function ProductGallery({ product, quality, snapshot }: { product: ProductDetails; quality: ImageQuality; snapshot: EngineSnapshot }) {
  const items = useMemo(() => galleryMedia(product), [product]);
  const [selected, setSelected] = useState(items[0].id);
  const [opened, setOpened] = useState<string | null>(null);
  const index = galleryIndex(items, selected);
  const item = items[index];
  const view = item.kind === 'image' ? item.view : undefined;
  const variant = view?.[quality];
  const path = selectImagePath(product, quality, view);
  const playingClip = item.kind === 'video' && opened === item.id;
  function select(id: string) {
    if (id === item.id) return;
    setOpened(null);
    setSelected(id);
  }
  function move(direction: -1 | 1) {
    const next = adjacentMedia(items, selected, direction);
    if (next) select(next);
  }
  useEffect(() => {
    if (item.id !== selected) { setSelected(item.id); setOpened(null); }
  }, [item.id, selected]);
  useEffect(() => {
    const owner = `gallery:${product.id}`;
    // No speculative image work while the user is viewing/playing a clip.
    publicMediaManager.setContext(owner, item.kind === 'image' ? product.media.filter(media => media.id !== view?.id).map(media => ({
      path: media.low.path, bytes: media.low.bytes, priority: 100,
    })) : []);
    return () => publicMediaManager.setContext(owner, []);
  }, [product, item.kind, view?.id]);
  return <section className="detail-gallery" aria-label="Product media gallery">
    <div className="gallery-main">
      {item.kind === 'image' ? <div className="detail-image">
        <AdaptiveImage path={path} optimized={quality === 'low'} alt={`${product.name} — ${view?.label ?? 'product image'}`}
          width={variant?.width ?? 960} height={variant?.height ?? 600} decoding="async" />
      </div> : <div className="product-video gallery-clip">
        {playingClip ? <VideoPlayer key={item.id} product={product.id} manifest={item.manifest} snapshot={snapshot} onClose={()=>setOpened(null)}/>
          : <div className="gallery-video-placeholder">
            <span className="gallery-play-symbol" aria-hidden="true">▶</span>
            <strong>{item.label}</strong>
            <p>{item.manifest.illustration ? 'Animated product illustration, not live camera footage.' : 'Product media clip.'}</p>
            <p>{item.manifest.duration}s · {item.manifest.high.mime.includes('mp4a.40.2')?'Audio available (starts muted)':'Silent'} · Adaptive 720p / 360p</p>
            <button className="secondary-button" type="button" onClick={()=>setOpened(item.id)}>Watch video</button>
          </div>}
      </div>}
    </div>
    <div className="gallery-navigation">
      <button type="button" className="secondary-button" aria-label="Previous media" onClick={()=>move(-1)} disabled={index===0}>← Previous</button>
      <span aria-live="polite">{index+1} / {items.length} · {item.kind==='image'?'Image':'Clip'}</span>
      <button type="button" className="secondary-button" aria-label="Next media" onClick={()=>move(1)} disabled={index===items.length-1}>Next →</button>
    </div>
    <div className="gallery-tabs media-thumbnails" role="group" aria-label="Product images and videos">
      {items.map(media => <button key={media.id} type="button" aria-label={media.label} title={media.label} aria-pressed={item.id===media.id}
        onClick={()=>select(media.id)} className="media-thumbnail">
        {media.kind==='image' ? <AdaptiveImage path={selectImagePath(product,'low',media.view)} optimized alt="" width={72} height={46} loading="lazy" decoding="async"/>
          : <span className="media-clip-thumbnail" aria-hidden="true">▶ <small>{media.manifest.duration}s</small></span>}
        <span className="media-thumbnail-label">{media.label}</span>
      </button>)}
    </div>
    {variant && <details className="media-inspector">
      <summary>Media information</summary>
      <dl><div><dt>Selected quality policy</dt><dd>{quality === 'low' ? 'Low' : 'Standard'}</dd></div>
        <div><dt>Image dimensions</dt><dd>{variant.width} × {variant.height} px</dd></div>
        <div><dt>File size</dt><dd>{(variant.bytes / 1024).toFixed(2)} KiB</dd></div>
        <div><dt>Format</dt><dd>{variant.mime_type}</dd></div></dl>
      <p>Selected variant on server; an offline fallback may use the other cached quality. Not measured network transfer.</p>
    </details>}
  </section>;
}

import { useEffect, useMemo, useRef, useState } from 'react';
import type { EngineSnapshot, ImageQuality } from '@webpulse/core';
import type { ProductDetails } from './product.types';
import { AdaptiveImage } from '../resources/AdaptiveImage';
import { publicMediaManager } from '../resources/publicMediaManager';
import { videoPreviewMetrics } from '../video/videoMetrics';
import { autoplayDecision } from '../video/videoPolicy';
import { VideoPlayer } from '../video/ProductVideo';
import { selectImagePath } from './mediaPolicy';
import { adjacentMedia, galleryIndex, galleryMedia } from './galleryMedia';

export type PreviewVisit = {consumed:boolean; deadline?:number};
export function ProductGallery({ product, quality, snapshot, allowAutoplay, previewVisit }: { product: ProductDetails; quality: ImageQuality; snapshot: EngineSnapshot; allowAutoplay: boolean; previewVisit: PreviewVisit }) {
  const items = useMemo(() => galleryMedia(product), [product]);
  const [selected, setSelected] = useState(items[0].id);
  const [opened, setOpened] = useState<string | null>(null);
  const galleryRef = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  const [autoAvailable, setAutoAvailable] = useState(!previewVisit.consumed);
  function consumePreview(){previewVisit.consumed=true;setAutoAvailable(false);}
  const [startKind, setStartKind] = useState<'automatic'|'manual'|null>(null);
  const [, updateContext] = useState(0);
  const firstClip = items.find(media=>media.kind==='video');
  const context = () => ({online:navigator.onLine, visible:allowAutoplay && inView && !document.hidden,
    reducedMotion:window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    saveData:Boolean((navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData)});
  const decision = firstClip ? autoplayDecision(snapshot,firstClip.manifest,Date.now(),context()) : {allowed:false,reason:'No video available'};
  const eligible = decision.allowed;
  const latest = useRef({snapshot, context, firstClip, autoAvailable}); latest.current={snapshot,context,firstClip,autoAvailable};
  useEffect(()=>{
    if (!galleryRef.current || typeof IntersectionObserver==='undefined') return;
    const observer = new IntersectionObserver(entries=>setInView(entries[0]?.isIntersecting && entries[0].intersectionRatio>=0.35),{threshold:[0,.35]});
    observer.observe(galleryRef.current);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const connection=(navigator as Navigator & {connection?:EventTarget}).connection;
    const update=()=>updateContext(n=>n+1);
    document.addEventListener('visibilitychange',update);window.addEventListener('online',update);window.addEventListener('offline',update);
    motion.addEventListener('change',update);connection?.addEventListener('change',update);
    return ()=>{document.removeEventListener('visibilitychange',update);window.removeEventListener('online',update);window.removeEventListener('offline',update);motion.removeEventListener('change',update);connection?.removeEventListener('change',update);};
  },[]);
  useEffect(()=>()=>videoPreviewMetrics.publish('No product gallery open'),[]);
  useEffect(()=>{
    videoPreviewMetrics.publish(opened ? (startKind==='automatic'?'Muted preview started on stable connection':'Playback requested from gallery') : !firstClip?'No video available':!autoAvailable?'Manual playback available · preview window ended or user took control':decision.reason);
  },[opened,startKind,firstClip,autoAvailable,decision.reason]);
  // A bounded one-shot preview: no late takeover of a customer's gallery, no oscillation on network changes.
  useEffect(()=>{previewVisit.deadline ??= Date.now()+12000;const timer=setTimeout(consumePreview,Math.max(0,previewVisit.deadline-Date.now())); return ()=>clearTimeout(timer);},[previewVisit]);
  useEffect(()=>{
    if (!eligible || !autoAvailable || opened || !firstClip) return;
    const timer=setTimeout(()=>{
      const current=latest.current;
      if (previewVisit.consumed || (previewVisit.deadline ?? 0)<=Date.now() || !current.autoAvailable || !current.firstClip || !autoplayDecision(current.snapshot,current.firstClip.manifest,Date.now(),current.context()).allowed) return;
      consumePreview(); setStartKind('automatic'); setSelected(current.firstClip.id); setOpened(current.firstClip.id);
    },1500);
    return ()=>clearTimeout(timer);
  },[eligible, autoAvailable, opened, firstClip?.id, previewVisit]);
  const index = galleryIndex(items, selected);
  const item = items[index];
  const view = item.kind === 'image' ? item.view : undefined;
  const variant = view?.[quality];
  const path = selectImagePath(product, quality, view);
  const playingClip = item.kind === 'video' && opened === item.id;
  function select(id: string) {
    consumePreview();
    if (id === item.id) return;
    const target=items.find(media=>media.id===id);
    setStartKind('manual');
    setOpened(target?.kind==='video' && autoplayDecision(snapshot,target.manifest,Date.now(),context()).allowed ? id : null);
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
  return <section ref={galleryRef} className="detail-gallery" aria-label="Product media gallery">
    <div className="gallery-main">
      {item.kind === 'image' ? <div className="detail-image">
        <AdaptiveImage path={path} optimized={quality === 'low'} alt={`${product.name} — ${view?.label ?? 'product image'}`}
          width={variant?.width ?? 960} height={variant?.height ?? 600} decoding="async" />
      </div> : <div className="product-video gallery-clip">
        {playingClip ? <VideoPlayer key={item.id} product={product.id} manifest={item.manifest} snapshot={snapshot} onClose={()=>{consumePreview();setOpened(null);}}/>
          : <div className="gallery-video-placeholder">
            <span className="gallery-play-symbol" aria-hidden="true">▶</span>
            <strong>{item.label}</strong>
            <p>{item.manifest.illustration ? 'Animated product illustration, not live camera footage.' : 'Product media clip.'}</p>
            <p>{item.manifest.duration}s · {item.manifest.high.mime.includes('mp4a.40.2')?'Audio available (starts muted)':'Silent'}</p>
            <button className="secondary-button" type="button" onClick={()=>{consumePreview();setStartKind('manual');setOpened(item.id);}}>Watch video</button>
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
    {item.kind==='image' && firstClip && <div className="gallery-preview-action"><button type="button" className="secondary-button" onClick={()=>{consumePreview();setStartKind('manual');setSelected(firstClip.id);setOpened(firstClip.id);}}>Watch product video</button></div>}

  </section>;
}

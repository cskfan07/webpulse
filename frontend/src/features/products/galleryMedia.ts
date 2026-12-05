import type { MediaView, ProductDetails } from './product.types';
import { productVideos } from '../video/videoManifest.js';
import { validUploadedVideo, type VideoManifest } from '../video/videoPolicy.js';

export type GalleryItem =
  | { id: string; kind: 'image'; label: string; view?: MediaView }
  | { id: string; kind: 'video'; label: string; manifest: VideoManifest };

/** Images first, followed by explicitly playable clips. Preserve existing video visibility rules. */
export function galleryMedia(product: ProductDetails): GalleryItem[] {
  const items: GalleryItem[] = product.media.length
    ? product.media.map(view => ({ id: `image:${view.id}`, kind: 'image', label: view.label, view }))
    : [{ id: 'image:overview', kind: 'image', label: 'Product image' }];
  if (product.video_disabled) return items;
  const demo = Object.hasOwn(productVideos, product.id) && product.high_image === `/media/${product.id}-high.webp` ? productVideos[product.id] : undefined;
  const clips = product.videos?.length ? product.videos.filter(validUploadedVideo)
    : product.video != null ? (validUploadedVideo(product.video) ? [product.video] : []) : demo ? [demo] : [];
  const seen = new Set<string>();
  for (const manifest of clips) {
    const id = `video:${manifest.high.init.path}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ id, kind: 'video', label: `Clip ${seen.size}`, manifest });
  }
  return items;
}
export function galleryIndex(items: readonly GalleryItem[], selected: string): number {
  return Math.max(0, items.findIndex(item => item.id === selected));
}
export function adjacentMedia(items: readonly GalleryItem[], selected: string, direction: -1 | 1): string | undefined {
  return items[galleryIndex(items, selected) + direction]?.id;
}

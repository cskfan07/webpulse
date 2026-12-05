import type { MediaView, Product } from './product.types';

// The UI consumes the SDK's effective policy; never the shadow-mode proposal.
export function selectImagePath(product: Product, quality: 'high' | 'low', view?: MediaView): string {
  return view ? view[quality].path : quality === 'low' ? product.low_image : product.high_image;
}

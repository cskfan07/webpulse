import type { VideoManifest } from "../video/videoPolicy";

export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  price_inr: number;
  high_image: string;
  low_image: string;
  in_stock: boolean;
  preview_media?: MediaVariant | null;
}

export interface MediaVariant {
  path: string;
  width: number;
  height: number;
  bytes: number;
  mime_type: string;
}

export interface MediaView {
  id: string;
  label: string;
  high: MediaVariant;
  low: MediaVariant;
}

export interface ProductDetails extends Product {
  specifications: { label: string; value: string }[];
  media: MediaView[];
  video?: VideoManifest | null;
  video_disabled?: boolean;
  videos?: VideoManifest[];
}

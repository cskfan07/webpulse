from pydantic import BaseModel, Field

class MediaVariant(BaseModel):
    path: str
    width: int
    height: int
    bytes: int
    mime_type: str


class Product(BaseModel):
    id: str
    name: str
    category: str
    description: str
    price_inr: int
    high_image: str
    low_image: str
    in_stock: bool
    preview_media: MediaVariant | None = None


class MediaView(BaseModel):
    id: str
    label: str
    high: MediaVariant
    low: MediaVariant


class ProductSpecification(BaseModel):
    label: str
    value: str


class VideoAsset(BaseModel):
    path: str
    bytes: int


class VideoRendition(BaseModel):
    height: int
    mime: str
    init: VideoAsset
    segments: list[VideoAsset]


class VideoManifest(BaseModel):
    duration: int
    segmentSeconds: int
    illustration: bool
    high: VideoRendition
    low: VideoRendition


class ProductDetails(Product):
    specifications: list[ProductSpecification]
    media: list[MediaView]
    video: VideoManifest | None = None
    video_disabled: bool = False
    videos: list[VideoManifest] = Field(default_factory=list)

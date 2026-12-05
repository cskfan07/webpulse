export function productHref(id: string): string {
  return `#product/${encodeURIComponent(id)}`;
}

export function parseProductRoute(hash: string): string | null {
  if (!hash.startsWith('#product/')) return null;
  try {
    const id = decodeURIComponent(hash.slice('#product/'.length));
    return id && id.length <= 64 && !id.includes('/') ? id : null;
  } catch {
    return null;
  }
}

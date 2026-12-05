import { publicCache } from '../cache/publicCache';
import { ProactiveMediaManager } from '@webpulse/core';
import { API_URL } from '../../services/api';

export const publicMediaManager = new ProactiveMediaManager({
  origin: new URL(API_URL || '/', window.location.href).origin,
  onCached: (path, blob) => { void publicCache.write(API_URL, path, blob); },
  blocked: () => document.hidden || navigator.onLine === false || Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData),
});

/* Generated per production build. No API or private request is intercepted. */
const SHELL = __BUILD_CACHE__;
const FILES = __SHELL_FILES__;
const POLICY = 'webpulse-shell-policy-v1';
const FLAG = '/__webpulse_shell_enabled__';
const FILE_SET = new Set(FILES);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(FILES.map(file => new Request(file, { cache: 'reload', credentials: 'omit', redirect: 'error' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('webpulse-shell-') && key !== SHELL && key !== POLICY) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.search || req.headers.has('range')) return;
  const navigation = req.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html');
  if (!navigation && !FILE_SET.has(url.pathname)) return;
  event.respondWith((async () => {
    let enabled = false;
    try { enabled = Boolean(await (await caches.open(POLICY)).match(FLAG)); } catch { /* bypass */ }
    if (!enabled) return fetch(req);
    const shell = await caches.open(SHELL);
    // A live navigation checks for a new deployment; the versioned shell is fallback only.
    if (navigation) {
      try { return await fetch(req); } catch (error) {
        const cached = await shell.match('/index.html'); if (cached) return cached; throw error;
      }
    }
    return await shell.match(url.pathname) ?? fetch(req);
  })());
});

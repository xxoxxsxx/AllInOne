// Only bundled local tools are cacheable. Never store server pages, search results, user images or API responses.
const cacheName = 'allinone-tools-v3';
const assets = [
  '/offline.html', '/favicon.ico', '/app-192.png', '/app-512.png', '/ui/theme.js', '/ui/theme.css', '/ui/controls.css', '/ui/studio.css', '/ui/studio.js',
  '/ui/mist.webp', '/ui/dusk.webp',
  ...['framelab', 'collage', 'qrlab'].flatMap(tool => ['index.html','app.js','style.css'].map(file => `/${tool}/${file}`)),
  '/collage/engine.js', '/collage/watermarks.js', '/collage/draft.js', '/collage/favicon.svg',
  '/framelab/assets/logo.svg', '/framelab/assets/favicon.ico', '/framelab/assets/moon-images.js', '/framelab/assets/exifr.umd.js',
  '/framelab/assets/fonts/MaShanZheng-Regular.ttf', '/framelab/assets/apple-touch-icon.png',
  '/framelab/exif-format.js', '/framelab/watermark-geometry.js', '/framelab/watermark-layers.js',
  '/qrlab/vendor/jsQR.min.js', '/qrlab/vendor/qrcode.min.js', '/qrlab/favicon.svg',
];
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  await cache.addAll(assets.map(path => new Request(path, { cache: 'reload', redirect: 'error' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('allinone-tools-') && name !== cacheName) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const asset = !url.search && assets.includes(url.pathname);
  if (!asset && req.mode !== 'navigate') return;
  event.respondWith((async () => {
    try {
      const response = await fetch(req);
      if (asset && response.ok && !response.redirected && await caches.has(cacheName)) {
        const copy = response.clone();
        event.waitUntil(caches.open(cacheName).then(cache => cache.put(req, copy)).catch(() => {}));
      }
      return response;
    } catch {
      const fallback = asset ? url.pathname : '/offline.html';
      return (await caches.match(fallback, { cacheName })) || Response.error();
    }
  })());
});

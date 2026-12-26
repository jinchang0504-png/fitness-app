// The page comes from the network first (so a deploy shows on the next open), with the cache as the
// offline fallback. Icons come from the cache and refresh in the background. API calls are POST, so they
// never pass through here.
// Version: bump VERSION here and APP_VERSION in index.html together on every deploy.
// ponytail: 먼지장부's worker (same origin) deletes every cache that isn't its own when it updates, so this
// cache can be emptied then; the network-first page re-fills it on the next open.
const VERSION = '1.1.0';
const CACHE = 'fit-' + VERSION;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

// Only this app's old caches: 먼지장부's caches share the origin.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('fit-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (e.request.mode === 'navigate') {
    e.respondWith(caches.open(CACHE).then(async cache => {
      try {
        const res = await Promise.race([fetch(e.request.url, { cache: 'no-store' }),
          new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]);
        if (res.ok) cache.put('index.html', res.clone());
        return res;
      } catch (err) {
        return (await cache.match('index.html')) || (await cache.match('./')) || Response.error();
      }
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(e.request);
    const net = fetch(e.request).then(res => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    if (!hit) return net;
    net.catch(() => {});
    return hit;
  }));
});

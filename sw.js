// The page comes from the network first (so a deploy shows on the next open), with the cache as the
// offline fallback. Icons come from the cache and refresh in the background. API calls are POST, so they
// never pass through here.
// Version: bump VERSION here and APP_VERSION in index.html together on every deploy.
// ponytail: 먼지장부's worker (same origin) deletes every cache that isn't its own when it updates, so this
// cache can be emptied then; the network-first page re-fills it on the next open.
const VERSION = '1.8.0';
const CACHE = 'fit-' + VERSION;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

// Only this app's old caches: 먼지장부's caches share the origin.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('fit-') && k !== CACHE && k !== 'fit-cfg').map(k => caches.delete(k))))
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

// Workout-day or meal alert. Pushes carry no data; the worker asks the API for today's text.
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    let title = '건강', body = '앱에서 오늘 할 일을 확인해줘', view = 'home';
    try {
      const cfg = await (await (await caches.open('fit-cfg')).match('cfg')).json();
      const res = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ token: cfg.token, action: 'pushText' }) });
      const out = await res.json();
      if (out.text) { body = out.text; title = out.title || title; view = out.view || view; }
    } catch (err) { /* keep the generic text */ }
    await self.registration.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', tag: view, data: { url: './#' + view } });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data && e.notification.data.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { if ('focus' in w) { await w.navigate(url).catch(() => {}); return w.focus(); } }
    return clients.openWindow(url);
  })());
});

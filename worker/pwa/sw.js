const offlineCache = 'x-domino-offline-v1';
const offlinePage = '/app-offline.html';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(offlineCache);
    await cache.add(new Request(offlinePage, { cache: 'reload' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('x-domino-offline-') && key !== offlineCache)
      .map(key => caches.delete(key)));
    await self.clients.claim();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      client.postMessage({ type: 'SW_UPDATED', version: offlineCache });
    }
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.mode !== 'navigate' ||
      url.origin !== self.location.origin ||
      (url.pathname !== '/' && url.pathname !== '/index.html')) return;

  event.respondWith(fetch(request, { cache: 'no-cache' }).catch(async () => {
    const cached = await (await caches.open(offlineCache)).match(offlinePage);
    return cached || Response.error();
  }));
});

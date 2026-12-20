const reactionClip = /* REACTION_CLIP */ null;
const buildVersion = /* BUILD_VERSION */ null;
const offlineCache = 'x-domino-offline-' + buildVersion;
const offlinePage = '/app-offline.html';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(offlineCache);
    await cache.add(new Request(offlinePage, { cache: 'reload' }));
    if (reactionClip) await cache.add(reactionClip).catch(() => {});
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('x-domino-offline-') && key !== offlineCache)
      .map(key => caches.delete(key)));
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'GET' && url.origin === self.location.origin && url.pathname === reactionClip) {
    event.respondWith(serveReactionClip(request));
    return;
  }
  if (request.method !== 'GET' || request.mode !== 'navigate' ||
      url.origin !== self.location.origin ||
      (url.pathname !== '/' && url.pathname !== '/index.html')) return;

  event.respondWith(fetch(request, { cache: 'no-cache' }).catch(async () => {
    const cached = await (await caches.open(offlineCache)).match(offlinePage);
    return cached || Response.error();
  }));
});

async function serveReactionClip(request) {
  const cache = await caches.open(offlineCache);
  const cached = await cache.match(reactionClip);
  if (!cached) return fetch(request);
  const range = request.headers.get('Range');
  if (!range) return cached;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) return fetch(request);

  const bytes = await cached.arrayBuffer();
  const start = match[1] ? Number(match[1]) : Math.max(0, bytes.byteLength - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), bytes.byteLength - 1) : bytes.byteLength - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + bytes.byteLength } });
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.byteLength,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('notificationclick', event => {
  event.notification?.close();
  const target = event.notification?.data?.url || '/';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const win of windows) {
      if (win.url.startsWith(self.location.origin) && 'focus' in win) {
        await win.focus();
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch {}
  const title = payload.title || 'X DOMINO';
  const body = payload.body || 'دورك دلوقتي أو وصلك دعوة جديدة!';
  const url = typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag: payload.tag || 'x-domino-push',
    renotify: true,
    vibrate: [120, 60, 120],
    data: { url }
  }));
});

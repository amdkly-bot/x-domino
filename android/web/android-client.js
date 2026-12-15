(() => {
  const mode = new URLSearchParams(location.search).get('mode');
  if (mode === 'hall') {
    document.documentElement.dataset.androidMode = mode;
    return;
  }
  if (!['solo', 'host', 'join'].includes(mode) || !window.AndroidGame) return;

  const pending = new Map();
  const originalFetch = window.fetch.bind(window);
  let requestId = 0;
  window.receiveDomino = (id, status, body) => {
    pending.get(id)?.(status, body);
  };

  window.fetch = async (resource, options = {}) => {
    const url = new URL(resource instanceof Request ? resource.url : resource, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return originalFetch(resource, options);
    if (url.pathname === '/api/account') return Response.json({ account: null });

    const request = new Request(url, options);
    if (request.signal.aborted) throw request.signal.reason;
    const headers = {};
    for (const key of ['X-Player-Key', 'X-Spectator-Key', 'Content-Type']) {
      if (request.headers.has(key)) headers[key] = request.headers.get(key);
    }
    const body = request.method === 'POST' ? await request.text() : null;
    if (request.signal.aborted) throw request.signal.reason;
    const envelope = JSON.stringify({ method: request.method, path: url.pathname + url.search, headers, body });
    const id = String(++requestId);
    return new Promise((resolve, reject) => {
      const finish = () => {
        pending.delete(id);
        request.signal.removeEventListener('abort', abort);
      };
      const abort = () => {
        finish();
        reject(request.signal.reason);
      };
      request.signal.addEventListener('abort', abort, { once: true });
      pending.set(id, (status, content) => {
        finish();
        resolve(new Response(status === 204 ? null : content, {
          status, headers: { 'Content-Type': 'application/json' }
        }));
      });
      AndroidGame.request(id, envelope);
    });
  };

  document.documentElement.dataset.androidMode = mode;
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      #install-app-btn, #club-install-btn, #badge-room, #club-home [onclick*="findPublicRoom"], #club-home [onclick*="'quick'"],
      #club-home [aria-label="الحساب والأصحاب"], #club-home [onclick*="openFriends"],
      #club-home [onclick*="openClubAccount"], .club-quick-dock, #club-top-coins-btn, .club-invite-actions,
      #setup-modal [onclick*="openFriends"], #setup-account-panel,
      #setup-spectators, label:has(#setup-spectators), #setup-host-watch { display: none !important; }
      [data-android-mode="solo"] #club-home [onclick*="showOnlineHome"],
      [data-android-mode="host"] #club-home [onclick*="'offline'"],
      [data-android-mode="join"] #club-home [onclick*="'offline'"],
      [data-android-mode="join"] [data-setup="online"][onclick*="'private'"],
      [data-android-mode="solo"] #club-home [onclick*="'private'"],
      [data-android-mode="host"] #club-home [onclick*="'solo'"],
      [data-android-mode="join"] #club-home [onclick*="'solo'"],
      [data-android-mode="join"] #setup-modal [onclick*="createOnlineRoom"] { display: none !important; }
    `;
    document.head.append(style);
    const room = document.querySelector('#club-home [onclick*="\'private\'"]');
    if (room) room.textContent = mode === 'host' ? 'افتح غرفة هوت سبوت' : 'انضم لغرفة الهوت سبوت';
  });
})();

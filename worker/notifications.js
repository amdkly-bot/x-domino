const CafeNotify = (() => {
  const storageKey = 'x-domino-notify';
  let enabled = false;
  let baseTitle = '';
  let lastTurnKey = '';
  let lastInviteKey = '';
  try { enabled = localStorage.getItem(storageKey) === '1'; } catch {}

  function supported() {
    return typeof window !== 'undefined' && 'Notification' in window && window.isSecureContext !== false;
  }

  function isEnabled() {
    return enabled && (!supported() || Notification.permission === 'granted');
  }

  function rememberTitle() {
    if (typeof document !== 'undefined' && !baseTitle) {
      baseTitle = document.title || 'X DOMINO';
    }
  }

  function setTitleAlert(active, text = '') {
    if (typeof document === 'undefined') return;
    rememberTitle();
    document.title = active && text ? `● ${text} — ${baseTitle}` : baseTitle;
  }

  async function send(title, body, tag, url = '/') {
    if (typeof document === 'undefined' || !document.hidden) return false;
    if (!supported() || !enabled || Notification.permission !== 'granted') return false;
    const options = { body, tag, renotify: true, vibrate: [120, 60, 120], data: { url } };
    try {
      const reg = await navigator.serviceWorker?.getRegistration?.();
      if (reg?.showNotification) {
        await reg.showNotification(title, options);
        return true;
      }
      const notice = new Notification(title, options);
      notice.onclick = () => {
        try { window.focus(); } catch {}
        notice.close();
      };
      return true;
    } catch {
      return false;
    }
  }

  async function setEnabled(next) {
    if (!next) {
      enabled = false;
      try { localStorage.setItem(storageKey, '0'); } catch {}
      return { enabled: false, permission: supported() ? Notification.permission : 'unsupported' };
    }
    if (!supported()) {
      return { enabled: false, permission: 'unsupported' };
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      try { perm = await Notification.requestPermission(); } catch { perm = 'denied'; }
    }
    enabled = perm === 'granted';
    try { localStorage.setItem(storageKey, enabled ? '1' : '0'); } catch {}
    return { enabled, permission: perm };
  }

  function turn(key, gameName = '') {
    if (!key || key === lastTurnKey) return;
    lastTurnKey = key;
    if (typeof document === 'undefined' || !document.hidden) return;
    const isEnLang = document.documentElement.lang === 'en';
    const label = isEnLang ? 'Your turn!' : 'دورك دلوقتي!';
    const body = gameName ? (isEnLang ? `It is your move in ${gameName}.` : `حان دورك في ${gameName}.`) : label;
    setTitleAlert(true, label);
    void send('X DOMINO', body, 'x-domino-turn', location.pathname + location.search);
  }

  function invite(key, sender = '', code = '') {
    if (!key || key === lastInviteKey) return;
    lastInviteKey = key;
    if (typeof document === 'undefined' || !document.hidden) return;
    const isEnLang = document.documentElement.lang === 'en';
    const title = isEnLang ? 'Game Invite — X DOMINO' : 'دعوة للعب — إكس دومينو';
    const body = sender
      ? (isEnLang ? `${sender} invited you to a table!` : `${sender} دعاك لطاولة!`)
      : (isEnLang ? 'You have a new table invite.' : 'وصلك دعوة لطاولة جديدة.');
    const target = code ? '/?room=' + encodeURIComponent(code) : '/?section=online';
    void send(title, body, 'x-domino-invite', target);
  }

  function clear() {
    setTitleAlert(false);
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) clear();
    });
    window.addEventListener('focus', clear);
  }

  return { supported, isEnabled, setEnabled, turn, invite, clear };
})();

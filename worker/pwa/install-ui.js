(() => {
  let installPrompt = null;
  let availableBuild;
  let dismissedBuild;
  let lastVersionCheck = 0;
  let registration;
  let applyingUpdate = false;
  const tr = (ar, en) => document.documentElement.lang === 'en' ? en : ar;
  const displayMode = matchMedia('(display-mode: standalone)');
  const appUrl = new URL('/', location.origin).href;
  if (/\bXDominoAndroid\/1\b/.test(navigator.userAgent)) window.AndroidApp = true;
  const isNativeApk = () => Boolean(window.AndroidApp) || location.hostname === 'appassets.androidplatform.net';
  const atTable = () => document.body?.classList.contains('at-table') || document.body?.classList.contains('board-playing');

  function updateInstallControls() {
    const nativeApk = isNativeApk();
    const button = document.getElementById('install-app-btn');
    const clubButton = document.getElementById('club-install-btn');
    const dialogButton = document.getElementById('install-app-now');
    const installed = displayMode.matches || navigator.standalone === true;
    if (button) button.hidden = installed || nativeApk;
    if (clubButton) clubButton.hidden = nativeApk;
    if (dialogButton) dialogButton.hidden = installed || nativeApk || !installPrompt;
  }

  function renderUpdatePrompt() {
    const notice = document.getElementById('app-update-notice');
    notice.hidden = !availableBuild || availableBuild === dismissedBuild || atTable();
  }

  async function applyUpdate() {
    if (atTable() || applyingUpdate || !availableBuild) return;
    applyingUpdate = true;
    const waiting = registration?.waiting;
    if (waiting) {
      await new Promise(resolve => {
        const activated = () => {
          if (['activated', 'redundant'].includes(waiting.state)) done();
        };
        const done = () => {
          clearTimeout(timeout);
          waiting.removeEventListener('statechange', activated);
          resolve();
        };
        const timeout = setTimeout(done, 4000);
        waiting.addEventListener('statechange', activated);
        waiting.postMessage({type:'ACTIVATE_UPDATE'});
      });
    }
    applyingUpdate = false;
    if (!atTable()) location.reload();
  }

  async function checkLatestBuild(force = false) {
    if (isNativeApk() || !window.isSecureContext || !navigator.onLine) return;
    const now = Date.now();
    if (!force && now - lastVersionCheck < 30000) return;
    lastVersionCheck = now;
    try {
      const res = await fetch('/', { method: 'HEAD', cache: 'no-cache' });
      const running = document.querySelector('meta[name="x-domino-build"]')?.content;
      const latest = res.headers.get('x-domino-build');
      if (res.ok && running && latest && latest !== running) {
        availableBuild = latest;
        renderUpdatePrompt();
      }
    } catch {
      // Ignore transient network failures during background sync check.
    }
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    updateInstallControls();
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    const dialog = document.getElementById('install-dialog');
    if (dialog?.open) dialog.close();
    updateInstallControls();
  });
  displayMode.addEventListener?.('change', updateInstallControls);

  function showInstallHelp() {
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const platform = ios ? 'ios' : /Android/i.test(ua) ? 'android' : 'desktop';
    for (const section of document.querySelectorAll('[data-install-platform]')) {
      section.hidden = section.dataset.installPlatform !== platform;
    }

    const dialog = document.getElementById('install-dialog');
    const status = document.getElementById('install-status');
    status.textContent = '';
    document.getElementById('install-link').hidden = true;
    updateInstallControls();
    if (!dialog.open) dialog.showModal();
  }

  async function installApp() {
    if (!installPrompt) {
      showInstallHelp();
      return;
    }

    const prompt = installPrompt;
    installPrompt = null;
    updateInstallControls();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === 'accepted') {
        const dialog = document.getElementById('install-dialog');
        if (dialog.open) dialog.close();
      }
    } catch {
      showInstallHelp();
    }
  }

  async function copyAppLink() {
    const status = document.getElementById('install-status');
    try {
      await navigator.clipboard.writeText(appUrl);
      status.textContent = tr('تم نسخ رابط اللعبة.', 'Game link copied.');
    } catch {
      const input = document.getElementById('install-link');
      input.value = appUrl;
      input.hidden = false;
      input.focus();
      input.select();
      status.textContent = tr('الرابط جاهز للنسخ.', 'Link ready to copy.');
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const dialog = document.getElementById('install-dialog');
    document.getElementById('install-app-btn')?.addEventListener('click', () => {
      if (dialog?.querySelector('a[download]')) showInstallHelp();
      else installApp();
    });
    document.getElementById('club-install-btn')?.addEventListener('click', showInstallHelp);
    document.getElementById('install-app-now')?.addEventListener('click', installApp);
    document.getElementById('install-close')?.addEventListener('click', () => dialog?.close());
    document.getElementById('install-copy-link')?.addEventListener('click', copyAppLink);
    updateInstallControls();

    document.getElementById('app-update-now')?.addEventListener('click', applyUpdate);
    document.getElementById('app-update-later')?.addEventListener('click', () => {
      dismissedBuild = availableBuild;
      renderUpdatePrompt();
    });
    window.addEventListener('x-domino-home', () => {
      renderUpdatePrompt();
      checkLatestBuild();
    });
    if ('serviceWorker' in navigator && !isNativeApk()) {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(reg => {
        registration = reg;
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed') checkLatestBuild(true);
          });
        });
        reg.update().catch(() => {});
        window.addEventListener('focus', () => {
          reg.update().catch(() => {});
          checkLatestBuild();
        });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
            checkLatestBuild();
          }
        });
      }).catch(() => {
        // The game remains available if the browser blocks installation.
      });
      checkLatestBuild();
    } else if (!isNativeApk()) {
      window.addEventListener('focus', () => checkLatestBuild());
      checkLatestBuild();
    }
  });
})();

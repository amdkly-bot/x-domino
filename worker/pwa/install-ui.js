(() => {
  let installPrompt = null;
  let updatePending = false;
  let lastVersionCheck = 0;
  let reloadingForUpdate = false;
  const tr = (ar, en) => document.documentElement.lang === 'en' ? en : ar;
  const displayMode = matchMedia('(display-mode: standalone)');
  const appUrl = new URL('/', location.origin).href;
  const isNativeApk = () => Boolean(window.AndroidApp) || location.hostname === 'appassets.androidplatform.net';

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

  function safeReloadForUpdate() {
    updatePending = true;
    if (reloadingForUpdate || document.body?.classList.contains('at-table')) return;
    reloadingForUpdate = true;
    location.reload();
  }

  async function checkLatestBuild() {
    if (isNativeApk() || !navigator.onLine) return;
    const now = Date.now();
    if (now - lastVersionCheck < 30000) return;
    lastVersionCheck = now;
    try {
      const res = await fetch('/', { method: 'HEAD', cache: 'no-cache' });
      const running = document.querySelector('meta[name="x-domino-build"]')?.content;
      const latest = res.headers.get('x-domino-build');
      if (running && latest && latest !== running) safeReloadForUpdate();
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

    window.addEventListener('x-domino-home', () => {
      if (updatePending) safeReloadForUpdate();
      else checkLatestBuild();
    });
    if ('serviceWorker' in navigator && !isNativeApk()) {
      let hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController) safeReloadForUpdate();
        hadController = true;
      });
      navigator.serviceWorker.addEventListener('message', event => {
        if (event.data?.type === 'SW_UPDATED' && hadController) safeReloadForUpdate();
      });
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(reg => {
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
      window.addEventListener('focus', checkLatestBuild);
      checkLatestBuild();
    }
  });
})();

(() => {
  let installPrompt = null;
  const displayMode = matchMedia('(display-mode: standalone)');
  const appUrl = new URL('/', location.origin).href;

  function updateInstallControls() {
    const button = document.getElementById('install-app-btn');
    const dialogButton = document.getElementById('install-app-now');
    const installed = displayMode.matches || navigator.standalone === true;
    if (button) button.hidden = installed;
    if (dialogButton) dialogButton.hidden = installed || !installPrompt;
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
    const button = document.getElementById('install-app-btn');
    if (button) button.hidden = true;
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
      const choice = await prompt.prompt();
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
      status.textContent = 'تم نسخ رابط اللعبة.';
    } catch {
      const input = document.getElementById('install-link');
      input.value = appUrl;
      input.hidden = false;
      input.focus();
      input.select();
      status.textContent = 'الرابط جاهز للنسخ.';
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    const dialog = document.getElementById('install-dialog');
    document.getElementById('install-app-btn').addEventListener('click', () => {
      if (/Android/i.test(navigator.userAgent) && dialog.querySelector('a[download]')) showInstallHelp();
      else installApp();
    });
    document.getElementById('install-app-now').addEventListener('click', installApp);
    document.getElementById('install-close').addEventListener('click', () => dialog.close());
    document.getElementById('install-copy-link').addEventListener('click', copyAppLink);
    updateInstallControls();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // The game remains available if the browser blocks installation.
      });
    }
  });
})();

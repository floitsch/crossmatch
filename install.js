// Copyright (C) 2027 Florian Loitsch.

const installButton = document.getElementById('install-app');
const installDialog = document.getElementById('install-dialog');
const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;
let installed = false;

function updateInstallButton() {
  installButton.hidden = !window.isSecureContext || standalone.matches || navigator.standalone || installed;
}

function installationInstructions() {
  const agent = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(agent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return 'In Safari, tap Share and choose Add to Home Screen. Turn on Open as Web App if offered, then tap Add.';
  if (/Android/.test(agent)) return 'From your browser menu, choose Install app or Add to Home screen.';
  if (/Macintosh/.test(agent) && /Safari/.test(agent) && !/Chrome|Chromium|Edg/.test(agent)) {
    return 'In Safari, open File and choose Add to Dock.';
  }
  if (/Windows/.test(agent) && /Firefox/.test(agent)) return 'Use the web apps button in the Firefox address bar.';
  return 'In Chrome or Edge, use the install icon in the address bar or choose Install Crossmatch from the browser menu.';
}

function showInstructions() {
  document.getElementById('install-instructions').textContent = installationInstructions();
  installDialog.showModal();
}

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installed = true;
  installPrompt = undefined;
  updateInstallButton();
});
standalone.addEventListener('change', updateInstallButton);

installButton.addEventListener('click', async () => {
  const prompt = installPrompt;
  if (!prompt && typeof navigator.install !== 'function') {
    showInstructions();
    return;
  }

  installPrompt = undefined;
  installButton.disabled = true;
  try {
    if (prompt) {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') installed = true;
    } else {
      await navigator.install();
      installed = true;
    }
  } catch (error) {
    if (error.name !== 'AbortError') showInstructions();
  } finally {
    installButton.disabled = false;
    updateInstallButton();
  }
});

updateInstallButton();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {
    // The regular website is available if local offline storage is unavailable.
  });
}

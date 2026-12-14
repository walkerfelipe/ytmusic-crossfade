// Roda no "isolated world": lê as configurações do chrome.storage
// e repassa para o script da página (page.js), que não tem acesso à API chrome.*.

const DEFAULTS = { enabled: true, duration: 6, manual: true, manualDuration: 6, curve: 'equal', trimSilence: true, debug: false };

function send(settings) {
  window.postMessage({ source: 'ytm-xfade-bridge', settings }, location.origin);
}

function load() {
  chrome.storage.sync.get(DEFAULTS, send);
}

load();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') load();
});

// page.js pede as configurações quando termina de carregar (caso tenha perdido a 1ª mensagem).
window.addEventListener('message', (e) => {
  if (e.source === window && e.data && e.data.source === 'ytm-xfade-page' && e.data.type === 'hello') {
    load();
  }
});

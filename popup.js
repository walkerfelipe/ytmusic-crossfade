const DEFAULTS = { enabled: true, duration: 6, manual: true, manualDuration: 6, curve: 'equal', trimSilence: true, debug: false };

const HINTS = {
  equal: 'Volume total constante durante a transição. Recomendado para músicas diferentes entre si.',
  linear: 'Uma sobe e a outra desce em linha reta. Dá uma leve queda de volume no meio.',
  scurve: 'Começa e termina devagar, com a troca mais rápida no meio.',
  exp: 'Fade em decibéis, como o ouvido percebe: a música nova só aparece de verdade no final.',
};

// Mesmas fórmulas do page.js (fade de entrada; a saída é o espelho).
function shape(curve, p) {
  switch (curve) {
    case 'linear': return p;
    case 'scurve': return 0.5 - 0.5 * Math.cos(Math.PI * p);
    case 'exp': return p <= 0 ? 0 : Math.pow(10, -3 * (1 - p));
    default: return Math.sin(p * Math.PI / 2);
  }
}

const $ = (id) => document.getElementById(id);
const save = (obj) => chrome.storage.sync.set(obj);

function drawPreview(curve) {
  const W = 200, H = 60, pad = 4, n = 60;
  const path = (f) => Array.from({ length: n + 1 }, (_, i) => {
    const p = i / n;
    const x = (p * W).toFixed(1);
    const y = (H - pad - f(p) * (H - 2 * pad)).toFixed(1);
    return `${i ? 'L' : 'M'}${x},${y}`;
  }).join('');
  $('preview').innerHTML =
    `<path d="${path((p) => shape(curve, 1 - p))}" fill="none" stroke="#9a9a9a" stroke-width="2"/>` +
    `<path d="${path((p) => shape(curve, p))}" fill="none" stroke="#ff4e45" stroke-width="2"/>`;
  $('curveHint').textContent = HINTS[curve] || '';
}

function refreshState() {
  $('body').classList.toggle('disabled', !$('enabled').checked);
  $('manualBox').classList.toggle('disabled', !$('manual').checked);
}

chrome.storage.sync.get(DEFAULTS, (s) => {
  $('enabled').checked = s.enabled;
  $('duration').value = s.duration;
  $('durationLabel').textContent = s.duration;
  $('trimSilence').checked = s.trimSilence;
  $('manual').checked = s.manual;
  $('manualDuration').value = s.manualDuration;
  $('manualDurationLabel').textContent = s.manualDuration;
  $('curve').value = s.curve;
  $('debug').checked = s.debug;
  drawPreview(s.curve);
  refreshState();
});

for (const id of ['enabled', 'manual', 'trimSilence', 'debug']) {
  $(id).addEventListener('change', (e) => { save({ [id]: e.target.checked }); refreshState(); });
}
for (const id of ['duration', 'manualDuration']) {
  $(id).addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $(id + 'Label').textContent = v;
    save({ [id]: v });
  });
}
$('curve').addEventListener('change', (e) => { save({ curve: e.target.value }); drawPreview(e.target.value); });

// Gera as imagens da página da loja (1280x800) a partir de HTML, desenhado num <canvas>.
// Uso: abrir store/promo.html servido pela pasta do projeto e chamar renderAll().
const TEXT = {
  en: {
    title: 'Real crossfade for YouTube Music',
    sub: 'One song blends into the next, smoothly, in a single tab.',
    bullets: [
      'True overlap: both songs play at the same time',
      'Also when you skip or pick another song',
      'Up to 30 s, four fade curves',
      'Skips the silence at the end of tracks',
      'No data collected. Open source.',
    ],
    popup: {
      secEnd: 'End of track', duration: 'Duration', trim: 'Skip silence at the end of the track',
      secManual: 'Manual skip', manual: 'Crossfade when you change songs manually',
      secCurve: 'Curve shape', curve: 'Curve', curveName: 'Equal power', out: 'out', in: 'in',
    },
  },
  pt: {
    title: 'Crossfade de verdade no YouTube Music',
    sub: 'Uma música se mistura com a próxima, suavemente, numa única aba.',
    bullets: [
      'Sobreposição real: as duas músicas tocam juntas',
      'Também quando você pula ou escolhe outra música',
      'Até 30 s e quatro curvas de fade',
      'Pula o silêncio no fim das faixas',
      'Não coleta dados. Código aberto.',
    ],
    popup: {
      secEnd: 'Fim da música', duration: 'Duração', trim: 'Pular silêncio no fim da música',
      secManual: 'Troca manual', manual: 'Crossfade ao trocar de música manualmente',
      secCurve: 'Formato da curva', curve: 'Curva', curveName: 'Potência constante', out: 'sai', in: 'entra',
    },
  },
};

function curvePath(f, W, H, pad) {
  const n = 60;
  return Array.from({ length: n + 1 }, (_, i) => {
    const p = i / n;
    return `${i ? 'L' : 'M'}${(p * W).toFixed(1)},${(H - pad - f(p) * (H - 2 * pad)).toFixed(1)}`;
  }).join('');
}

function check(on = true) {
  return `<span style="width:16px;height:16px;border-radius:3px;background:${on ? '#ff4e45' : '#333'};display:inline-flex;align-items:center;justify-content:center;flex:none">
    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12"><path d="M2 6.5l2.5 2.5L10 3.5" stroke="#fff" stroke-width="2" fill="none"/></svg></span>`;
}

function slider(pct) {
  return `<div style="position:relative;height:16px;margin:2px 0 6px"><div style="position:absolute;top:6px;left:0;right:0;height:4px;border-radius:2px;background:#3a3a3a"></div>
    <div style="position:absolute;top:6px;left:0;width:${pct}%;height:4px;border-radius:2px;background:#ff4e45"></div>
    <div style="position:absolute;top:0;left:calc(${pct}% - 8px);width:16px;height:16px;border-radius:50%;background:#ff4e45"></div></div>`;
}

function popupHTML(t, icon) {
  const row = 'display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 0';
  const h2 = 'font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#9a9a9a;margin:0 0 6px';
  const sec = 'border-top:1px solid #2c2c2c;padding:10px 0 4px';
  const W = 268, H = 70;
  const fin = (p) => Math.sin(p * Math.PI / 2);
  return `<div style="width:300px;box-sizing:border-box;padding:14px 16px 16px;background:#181818;color:#f1f1f1;font:13px/1.4 system-ui,'Segoe UI',sans-serif;border-radius:12px;box-shadow:0 24px 60px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.06)">
    <div style="${row};margin:0 0 6px"><div style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:14px"><img src="${icon}" width="20" height="20"/>Crossfade for YouTube Music</div>${check()}</div>
    <div style="${sec}"><div style="${h2}">${t.secEnd}</div>
      <div style="${row}"><span>${t.duration}</span><b style="color:#ff4e45">8 s</b></div>${slider(24)}
      <div style="${row}"><span>${t.trim}</span>${check()}</div></div>
    <div style="${sec}"><div style="${h2}">${t.secManual}</div>
      <div style="${row}"><span>${t.manual}</span>${check()}</div>
      <div style="${row}"><span>${t.duration}</span><b style="color:#ff4e45">4 s</b></div>${slider(10)}</div>
    <div style="${sec}"><div style="${h2}">${t.secCurve}</div>
      <div style="${row}"><span>${t.curve}</span><span style="background:#242424;border:1px solid #3a3a3a;border-radius:6px;padding:4px 8px">${t.curveName} ▾</span></div>
      <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;background:#202020;border-radius:6px;margin:6px 0 2px">
        <path d="${curvePath((p) => fin(1 - p), W, H, 5)}" fill="none" stroke="#9a9a9a" stroke-width="2.5"/>
        <path d="${curvePath(fin, W, H, 5)}" fill="none" stroke="#ff4e45" stroke-width="2.5"/></svg>
      <div style="display:flex;gap:12px;font-size:11px;color:#9a9a9a"><span>━ ${t.out}</span><span style="color:#ff4e45">━ <span style="color:#9a9a9a">${t.in}</span></span></div></div>
  </div>`;
}

// Duas ondas sobrepostas (a que sai e a que entra), decorativas.
function wavesSVG() {
  const W = 1280, H = 220, n = 400;
  const bars = (fn, color) => Array.from({ length: n }, (_, i) => {
    const x = (i / n) * W;
    const env = fn(i / n);
    const h = Math.max(2, env * (40 + 34 * Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11 + 1))));
    return `<rect x="${x.toFixed(1)}" y="${(H / 2 - h).toFixed(1)}" width="1.8" height="${(2 * h).toFixed(1)}" rx="0.9" fill="${color}"/>`;
  }).join('');
  const out = (p) => (p < 0.35 ? 1 : p > 0.75 ? 0 : Math.cos(((p - 0.35) / 0.4) * Math.PI / 2));
  const inn = (p) => (p < 0.35 ? 0 : p > 0.75 ? 1 : Math.sin(((p - 0.35) / 0.4) * Math.PI / 2));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;bottom:0;opacity:.55">
    ${bars(out, '#8f89b8')}${bars(inn, '#ff4e6a')}</svg>`;
}

function slideHTML(lang, icon) {
  const t = TEXT[lang];
  return `<div xmlns="http://www.w3.org/1999/xhtml" style="width:1280px;height:800px;position:relative;overflow:hidden;
      background:radial-gradient(1200px 700px at 20% 10%,#2a2540 0%,#121018 60%,#0b0a10 100%);color:#fff;font-family:system-ui,'Segoe UI',sans-serif">
    ${wavesSVG()}
    <div style="position:absolute;left:90px;top:120px;width:640px">
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:28px"><img src="${icon}" width="56" height="56"/>
        <span style="font-size:22px;font-weight:600;color:#cfcbe6">Crossfade for YouTube Music</span></div>
      <div style="font-size:50px;line-height:1.1;font-weight:800;letter-spacing:-.5px">${t.title}</div>
      <div style="font-size:22px;line-height:1.4;color:#cfcbe6;margin:18px 0 30px">${t.sub}</div>
      ${t.bullets.map((b) => `<div style="display:flex;align-items:center;gap:12px;font-size:20px;margin:12px 0;color:#eceaf6">
        <span style="width:10px;height:10px;border-radius:50%;background:#ff4e6a;flex:none"></span>${b}</div>`).join('')}
    </div>
    <div style="position:absolute;right:110px;top:110px">${popupHTML(t.popup, icon)}</div>
  </div>`;
}

async function toDataURL(url) {
  const blob = await fetch(url).then((r) => r.blob());
  return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
}

async function renderSlide(lang) {
  const icon = await toDataURL('/icons/icon-128.png');
  const html = slideHTML(lang, icon);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 800;
  c.getContext('2d').drawImage(img, 0, 0);
  return { html, png: c.toDataURL('image/png') };
}

async function renderAll() {
  const out = {};
  for (const [i, lang] of [['1', 'en'], ['2', 'pt']]) {
    const r = await renderSlide(lang);
    out[lang] = r;
    await fetch(`/screenshot-${i}.png`, { method: 'POST', body: r.png.split(',')[1] });
  }
  document.body.innerHTML = `<img src="${out.en.png}" style="width:100%;display:block">`;
  return Object.keys(out);
}

// YT Music Crossfade: roda no "MAIN world" da página, antes dos scripts do YouTube.
//
// Ideia:
//  1. Intercepta o MediaSource (MSE) do player e guarda uma cópia dos pedaços de
//     áudio que o YouTube Music baixa (o player baixa bem antes de tocar).
//  2. Alguns segundos antes do fim, decodifica o final da música atual num AudioBuffer.
//  3. No ponto de crossfade, toca esse final pela Web Audio (com fade out) e manda
//     o player pular para a próxima música, que entra com fade in.
//     Resultado: as duas músicas tocam sobrepostas, numa única aba e num único player.

(() => {
  'use strict';
  if (window.__ytmXfadeLoaded) return;
  window.__ytmXfadeLoaded = true;

  const TAG = '[YTM Crossfade]';
  const DEFAULTS = {
    enabled: true,
    duration: 6,          // crossfade no fim da música (s)
    manual: true,
    manualDuration: 6,    // crossfade na troca manual (s)
    curve: 'equal',       // equal | linear | scurve | exp
    trimSilence: true,    // começa o crossfade antes do silêncio do fim da faixa
    debug: false,
  };
  const CURVES = ['equal', 'linear', 'scurve', 'exp'];
  const settings = { ...DEFAULTS };
  const log = (...a) => { if (settings.debug) console.log(TAG, ...a); };
  const warn = (...a) => console.warn(TAG, ...a);

  const MAX_DURATION = 30;
  const PREP_LEAD = 5;          // segundos antes do crossfade para começar a decodificar
  const MAX_STORE_BYTES = 48e6; // limite de memória por faixa
  const SILENCE_MAX = 15;       // maior silêncio no fim da faixa que será pulado (s)
  const SILENCE_LEVEL = 0.003;  // ~ -50 dB: abaixo disso conta como silêncio

  // ---------------------------------------------------------------------------
  // Configurações (vindas do bridge.js)
  // ---------------------------------------------------------------------------
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'ytm-xfade-bridge') return;
    const s = e.data.settings || {};
    const secs = (x, def) => {
      const n = Number(x);
      return Number.isFinite(n) ? Math.min(MAX_DURATION, Math.max(1, n)) : def;
    };
    settings.enabled = s.enabled !== false;
    settings.duration = secs(s.duration, DEFAULTS.duration);
    settings.manual = s.manual !== false;
    settings.manualDuration = secs(s.manualDuration, DEFAULTS.manualDuration);
    settings.curve = CURVES.includes(s.curve) ? s.curve : DEFAULTS.curve;
    settings.trimSilence = s.trimSilence !== false;
    settings.debug = !!s.debug;
    log('configurações', { ...settings });
  });
  window.postMessage({ source: 'ytm-xfade-page', type: 'hello' }, location.origin);

  // ---------------------------------------------------------------------------
  // 1. Captura do MSE
  // ---------------------------------------------------------------------------
  const MSClasses = [window.MediaSource, window.ManagedMediaSource].filter(Boolean);
  const sbStore = new WeakMap();  // SourceBuffer -> store
  const msStore = new WeakMap();  // MediaSource  -> store (de áudio)
  const urlToMs = new Map();      // blob: URL    -> MediaSource
  let latestStore = null;

  const isMediaSource = (o) => MSClasses.some((C) => o instanceof C);

  const origCreateURL = URL.createObjectURL;
  URL.createObjectURL = function (obj) {
    const url = origCreateURL.apply(this, arguments);
    try {
      if (isMediaSource(obj)) {
        urlToMs.set(url, obj);
        while (urlToMs.size > 6) urlToMs.delete(urlToMs.keys().next().value);
      }
    } catch (_) { /* ignora */ }
    return url;
  };

  for (const C of MSClasses) {
    const origAdd = C.prototype.addSourceBuffer;
    C.prototype.addSourceBuffer = function (mime) {
      const sb = origAdd.apply(this, arguments);
      try {
        if (/^audio\//i.test(String(mime))) {
          const store = { mime: String(mime), init: null, chunks: [], bytes: 0, seq: 0 };
          sbStore.set(sb, store);
          msStore.set(this, store);
          latestStore = store;
          log('SourceBuffer de áudio criado:', mime);
        }
      } catch (_) { /* ignora */ }
      return sb;
    };
  }

  function getRanges(sb) {
    try {
      const b = sb.buffered, out = [];
      for (let i = 0; i < b.length; i++) out.push([b.start(i), b.end(i)]);
      return out;
    } catch (_) { return null; }
  }

  // Intervalo de tempo que apareceu em "after" e não existia em "before".
  function newRange(before, after) {
    if (!before || !after) return null;
    let s = Infinity, e = -Infinity;
    for (const [a, b] of after) {
      let segs = [[a, b]];
      for (const [c, d] of before) {
        segs = segs.flatMap(([x, y]) => {
          if (d <= x || c >= y) return [[x, y]];
          const r = [];
          if (c > x) r.push([x, c]);
          if (d < y) r.push([d, y]);
          return r;
        });
      }
      for (const [x, y] of segs) {
        if (y - x > 0.001) { s = Math.min(s, x); e = Math.max(e, y); }
      }
    }
    return s < e ? [s, e] : null;
  }

  function copyBytes(data) {
    if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
    if (ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    }
    return null;
  }

  function isInitSegment(u8) {
    if (u8.length < 8) return false;
    // WebM: cabeçalho EBML 1A 45 DF A3
    if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf && u8[3] === 0xa3) return true;
    // MP4: caixa 'ftyp' ou 'moov'
    const box = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
    return box === 'ftyp' || box === 'moov';
  }

  const origAppend = SourceBuffer.prototype.appendBuffer;
  SourceBuffer.prototype.appendBuffer = function (data) {
    const store = sbStore.get(this);
    if (!store) return origAppend.apply(this, arguments);

    const before = getRanges(this);
    // O YouTube Music toca sem pausa (gapless): a próxima faixa é colada no MESMO
    // SourceBuffer com outro timestampOffset. Guardamos o offset para separar as faixas.
    let tso = 0;
    try { tso = this.timestampOffset; } catch (_) { /* ignora */ }
    const result = origAppend.apply(this, arguments); // se lançar exceção, não capturamos nada
    try {
      const u8 = copyBytes(data);
      if (u8 && u8.length) {
        if (isInitSegment(u8)) {
          store.init = u8;
        } else if (store.init) {
          const chunk = { data: u8, init: store.init, tso, start: null, end: null, seq: store.seq++ };
          store.chunks.push(chunk);
          store.bytes += u8.length;
          while (store.bytes > MAX_STORE_BYTES && store.chunks.length > 1) {
            store.bytes -= store.chunks.shift().data.length;
          }
          const sb = this;
          sb.addEventListener('updateend', () => {
            const r = newRange(before, getRanges(sb));
            if (r) { chunk.start = r[0]; chunk.end = r[1]; }
          }, { once: true });
        }
      }
    } catch (e) { warn('erro capturando áudio', e); }
    return result;
  };

  function storeFor(video) {
    const ms = urlToMs.get(video.src);
    return (ms && msStore.get(ms)) || latestStore;
  }

  // ---------------------------------------------------------------------------
  // 2. Grafo de áudio (Web Audio)
  // ---------------------------------------------------------------------------
  let ctx = null;
  const graphs = new WeakMap(); // <video> -> { gain }

  function ensureContext() {
    if (!ctx) {
      // O Chrome só deixa o AudioContext tocar depois de alguma interação do usuário.
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
      ctx = new AudioContext({ latencyHint: 'playback' });
      ctx.addEventListener('statechange', () => {
        log('AudioContext:', ctx.state);
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      });
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function graphFor(video) {
    let g = graphs.get(video);
    if (g) return g;
    const c = ensureContext();
    // Só "sequestra" o áudio do <video> com o contexto já rodando; senão a música ficaria muda.
    if (!c || c.state !== 'running') return null;
    try {
      const src = c.createMediaElementSource(video);
      const gain = c.createGain();
      src.connect(gain).connect(c.destination);
      // "Escuta" o que o player está tocando agora, para sincronizar o áudio decodificado com ele.
      const analyser = c.createAnalyser();
      analyser.fftSize = 32768;
      src.connect(analyser);
      g = { gain, analyser };
      graphs.set(video, g);
      video.addEventListener('volumechange', () => { if (xf && xf.armed) disarm('volume alterado'); });
      log('áudio do player conectado à Web Audio');
      return g;
    } catch (e) {
      warn('não foi possível conectar o áudio do player', e);
      return null;
    }
  }

  for (const ev of ['pointerdown', 'keydown']) {
    window.addEventListener(ev, () => {
      ensureContext();
      const v = getVideo();
      if (v) graphFor(v);
    }, { capture: true, passive: true });
  }

  // Formato do fade de ENTRADA (0 → 1). O de saída é o espelho: shape(1 - p).
  function shape(p) {
    switch (settings.curve) {
      case 'linear': return p;                                   // reta; leve queda no meio
      case 'scurve': return 0.5 - 0.5 * Math.cos(Math.PI * p);   // começa e termina devagar
      case 'exp':    return p <= 0 ? 0 : Math.pow(10, -3 * (1 - p)); // linear em dB (-60 dB → 0 dB)
      default:       return Math.sin(p * Math.PI / 2);            // potência constante
    }
  }

  function fadeCurve(from, to, n = 128) {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = i / (n - 1);
      out[i] = to > from ? from + (to - from) * shape(p) : to + (from - to) * shape(1 - p);
    }
    return out;
  }

  // Segundos de silêncio no fim do buffer (até SILENCE_MAX).
  function trailingSilence(buffer) {
    const sr = buffer.sampleRate;
    const chans = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) chans.push(buffer.getChannelData(c));
    const stop = Math.max(0, buffer.length - Math.floor(SILENCE_MAX * sr));
    for (let i = buffer.length - 1; i >= stop; i--) {
      for (const ch of chans) {
        if (Math.abs(ch[i]) > SILENCE_LEVEL) return (buffer.length - 1 - i) / sr;
      }
    }
    return (buffer.length - stop) / sr;
  }

  function setGain(param, value, at, rampSecs = 0) {
    // cancelAndHoldAtTime interrompe com segurança uma curva que esteja no meio.
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(at);
    } else {
      param.cancelScheduledValues(at);
      param.setValueAtTime(param.value, at);
    }
    param.linearRampToValueAtTime(value, at + Math.max(rampSecs, 0.005));
  }

  // ---------------------------------------------------------------------------
  // 3. Player do YouTube Music
  // ---------------------------------------------------------------------------
  function getVideo() {
    return document.querySelector('#movie_player video') ||
           document.querySelector('video.html5-main-video') ||
           document.querySelector('video');
  }

  function isAdPlaying() {
    const p = document.getElementById('movie_player');
    return !!(p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')));
  }

  function repeatMode() {
    const bar = document.querySelector('ytmusic-player-bar');
    if (!bar) return 'NONE';
    return String(bar.getAttribute('repeat-mode') || bar.getAttribute('repeat-mode_') ||
                  bar.repeatMode_ || bar.repeatMode || 'NONE').toUpperCase();
  }

  function getPlayer() {
    const p = document.getElementById('movie_player');
    return p && typeof p.getCurrentTime === 'function' && typeof p.getDuration === 'function' ? p : null;
  }

  // Tempo DENTRO da faixa atual (o <video> tem uma linha do tempo contínua entre faixas).
  function trackInfo(p) {
    let vid = '';
    try { vid = (p.getVideoData && p.getVideoData().video_id) || ''; } catch (_) { /* ignora */ }
    return { vid, cur: Number(p.getCurrentTime()) || 0, dur: Number(p.getDuration()) || 0 };
  }

  function goToNext(p) {
    if (repeatMode() === 'ONE') {
      p.seekTo(0, true);
      return 'repeat';
    }
    const btn = document.querySelector('ytmusic-player-bar .next-button') ||
                document.querySelector('.next-button');
    if (btn) { btn.click(); return 'button'; }
    if (typeof p.nextVideo === 'function') { p.nextVideo(); return 'api'; }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 4. Preparação: decodificar o final da faixa atual
  // ---------------------------------------------------------------------------
  function concat(init, chunks) {
    let len = init.length;
    for (const c of chunks) len += c.data.length;
    const out = new Uint8Array(len);
    out.set(init, 0);
    let off = init.length;
    for (const c of chunks) { out.set(c.data, off); off += c.data.length; }
    return out;
  }

  const sameTrack = (a, b) => a.init === b.init && a.tso === b.tso;

  // Índice do pedaço (mais recente) que contém mediaTime.
  function indexAt(chunks, mediaTime) {
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i];
      if (c.start != null && c.start <= mediaTime + 0.05 && c.end > mediaTime) return i;
    }
    return -1;
  }

  // Decodifica o áudio da faixa que toca em mediaTime, cobrindo [from, until].
  // until = Infinity → até o último pedaço baixado da faixa.
  // minEnd → o pedaço final precisa chegar pelo menos até aqui (senão: tentar de novo depois).
  // Retorna { buffer, endTime }: o buffer termina exatamente em endTime (linha do tempo do <video>).
  async function decodeWindow(store, mediaTime, from, until, minEnd) {
    const chunks = store.chunks;
    const hi = indexAt(chunks, mediaTime);
    if (hi < 0) return { retry: true, reason: 'posição atual não está nos pedaços capturados' };
    const ref = chunks[hi];

    let last = -1, best = -1;
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      if (c.end == null || !sameTrack(c, ref)) continue;
      if (c.end >= until && (last < 0 || c.end < chunks[last].end)) last = i;
      if (best < 0 || c.end >= chunks[best].end) best = i;
    }
    if (last < 0) last = best;
    const endTime = chunks[last].end;
    if (endTime < minEnd) return { retry: true, reason: 'áudio à frente ainda não foi baixado' };

    const need = endTime - from;
    let first = last;
    while (first > 0 && sameTrack(chunks[first - 1], ref) &&
           !(chunks[first].start != null && chunks[first].start <= from - 0.5)) {
      first--;
    }

    // Se o primeiro pedaço começar no meio de um bloco do container, a decodificação
    // pode falhar ou ficar curta: recua mais alguns pedaços e tenta de novo.
    for (let attempt = 0; attempt < 8 && first >= 0; attempt++) {
      if (!sameTrack(chunks[first], ref)) break;
      const sel = chunks.slice(first, last + 1).filter((c) => sameTrack(c, ref));
      try {
        const bytes = concat(ref.init, sel);
        const buffer = await ctx.decodeAudioData(bytes.buffer);
        if (buffer.duration >= need) return { buffer, endTime };
      } catch (_) { /* recua */ }
      first--;
    }
    return { retry: false, reason: 'não foi possível decodificar o áudio da faixa' };
  }

  // ---------------------------------------------------------------------------
  // 5. Motor do crossfade
  // ---------------------------------------------------------------------------
  let prep = null;      // final da faixa, para o crossfade automático
  let ahead = null;     // próximos segundos a partir da posição atual, para a troca manual
  let xf = null;        // crossfade em andamento
  let last = null;      // última posição vista: { video, vid, media, ctx, playing }
  let manualStamp = 0;  // evita disparar duas vezes na mesma troca
  const handled = new Set();

  function tick() {
    const v = getVideo();
    const p = getPlayer();
    const tr = p ? trackInfo(p) : null;
    if (v && ctx) {
      last = { video: v, vid: tr && tr.vid, media: v.currentTime, ctx: ctx.currentTime,
               playing: !v.paused && !v.seeking && !isAdPlaying() };
    }

    if (xf) { updateCrossfade(); return; }
    if (!settings.enabled || !v || !p || v.paused || v.seeking || isAdPlaying()) return;
    if (!tr.vid || tr.dur <= 0) return;

    const g = graphFor(v);
    if (!g) return; // sem interação do usuário ainda → sem Web Audio

    // Em faixas curtas o crossfade é limitado a 1/3 da duração.
    const N = Math.min(settings.duration, tr.dur / 3);
    const remaining = tr.dur - tr.cur; // a API arredonda a duração; o fim exato vem dos pedaços
    const trackEnd = v.currentTime + remaining;
    const extra = settings.trimSilence ? SILENCE_MAX : 0;

    if (settings.manual) refreshAhead(v, tr.vid, trackEnd);

    if (N < 1) return;
    const key = tr.vid;
    if (remaining > N + extra + PREP_LEAD) {
      handled.delete(key); // permite crossfade de novo se a faixa recomeçar (ex.: repetir uma)
      if (prep && prep.key === key) prep = null;
      return;
    }
    if (handled.has(key)) return;

    if (!prep || prep.key !== key) prep = { key, status: 'retry', nextTry: 0 };

    if (prep.status === 'retry' && performance.now() >= prep.nextTry) {
      const store = storeFor(v);
      if (!store) { prep.status = 'fail'; warn('nenhum áudio capturado para esta faixa'); return; }
      prep.status = 'pending';
      const from = Math.max(trackEnd - N - extra - 1.5, v.currentTime - 0.5);
      decodeWindow(store, v.currentTime, from, Infinity, trackEnd - 1.5).then((r) => {
        if (!prep || prep.key !== key) return;
        if (r.buffer) {
          // Silêncio no fim: o crossfade termina onde o som acaba, não onde o arquivo acaba.
          let silence = settings.trimSilence ? trailingSilence(r.buffer) : 0;
          silence = silence > 0.5 ? silence - 0.2 : 0;
          const audioEnd = r.endTime - silence;
          Object.assign(prep, { status: 'ok', buffer: r.buffer, endTime: r.endTime, audioEnd });
          log(`final decodificado: ${r.buffer.duration.toFixed(2)}s (fim em ${r.endTime.toFixed(2)}` +
              (silence ? `, ${silence.toFixed(1)}s de silêncio pulados)` : ')'));
        } else if (r.retry) {
          Object.assign(prep, { status: 'retry', nextTry: performance.now() + 500 });
          log(r.reason);
        } else { prep.status = 'fail'; warn(r.reason); }
      });
      return;
    }

    const exactRemaining = prep.status === 'ok' ? prep.audioEnd - v.currentTime : remaining;
    if (exactRemaining <= N) {
      handled.add(key);
      if (prep.status === 'ok') startAutoCrossfade(v, p, g, prep, key, N);
      else log('crossfade pulado nesta faixa:', prep.status);
    }
  }

  // Mantém decodificados os próximos segundos da faixa, para a troca manual.
  function refreshAhead(v, vid, trackEnd) {
    const N = settings.manualDuration;
    const t = v.currentTime;
    if (ahead && ahead.pending) return;
    if (ahead && ahead.retryAt && performance.now() < ahead.retryAt && ahead.vid === vid) return;
    if (ahead && ahead.buffer && ahead.vid === vid && ahead.video === v) {
      const start = ahead.endTime - ahead.buffer.duration;
      const enough = ahead.endTime - t >= N + 1 || ahead.endTime >= trackEnd - 0.5;
      if (t >= start + 0.1 && enough) return;
    }
    const store = storeFor(v);
    if (!store) return;
    const job = { vid, video: v, pending: true };
    ahead = job;
    decodeWindow(store, t, t - 0.5, t + N + 10, Math.min(t + N + 1, trackEnd - 0.5)).then((r) => {
      if (ahead !== job) return;
      job.pending = false;
      if (r.buffer) {
        Object.assign(job, { buffer: r.buffer, endTime: r.endTime, store });
        log(`troca manual pronta: ${(r.endTime - t).toFixed(1)}s à frente decodificados`);
      } else {
        job.retryAt = performance.now() + (r.retry ? 500 : 3000);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Sincronia: compara o que o player está tocando com o áudio decodificado
  // ---------------------------------------------------------------------------
  const HANDOFF = 0.04;   // passagem player → áudio decodificado (s); sinais idênticos, curva linear
  const ARM_TIMEOUT = 1.5; // troca manual "armada" no clique espera até isso pela troca de faixa
  const monoCache = new WeakMap();

  function monoOf(buffer) {
    let m = monoCache.get(buffer);
    if (m) return m;
    const n = buffer.length, C = buffer.numberOfChannels;
    m = new Float32Array(n);
    for (let c = 0; c < C; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < n; i++) m[i] += d[i] / C; // mesmo downmix do AnalyserNode
    }
    monoCache.set(buffer, m);
    return m;
  }

  // Acha, por correlação, em que ponto do buffer o player está. Retorna
  // { pos, tA, level, corr }: no instante tA (tempo do AudioContext) o player estava em
  // `pos` segundos do buffer, tocando com o ganho `level` em relação ao buffer.
  function measureSync(g, buffer, estPos) {
    const an = g.analyser;
    const sr = ctx.sampleRate;
    if (!an || buffer.sampleRate !== sr) return null;

    const data = new Float32Array(an.fftSize);
    let tA;
    for (let k = 0; k < 3 && tA === undefined; k++) {
      const t1 = ctx.currentTime;
      an.getFloatTimeDomainData(data);
      if (ctx.currentTime === t1) tA = t1; // leitura não atravessou um bloco de áudio
    }
    if (tA === undefined) return null;

    const M = 4096, D = 4, R = Math.round(0.25 * sr);
    const tpl = data.subarray(data.length - M);
    let te = 0;
    for (let i = 0; i < M; i++) te += tpl[i] * tpl[i];
    if (te / M < 1e-6) return null; // trecho quase mudo: não dá para correlacionar

    const mono = monoOf(buffer);
    const e = Math.round(estPos * sr) - 1;
    const lo = Math.max(M - 1, e - R), hi = Math.min(mono.length - 1, e + R);
    if (hi - lo < 2 * D) return null;

    // 1) busca grossa, com tudo reduzido 4x
    const Md = M / D;
    const td = new Float32Array(Md);
    for (let i = 0; i < Md; i++) {
      let s = 0;
      for (let j = 0; j < D; j++) s += tpl[i * D + j];
      td[i] = s / D;
    }
    let tde = 0;
    for (let i = 0; i < Md; i++) tde += td[i] * td[i];
    const base = lo - M + 1;
    const Ld = Math.floor((hi - base + 1) / D);
    const bd = new Float32Array(Ld);
    for (let i = 0; i < Ld; i++) {
      let s = 0;
      for (let j = 0; j < D; j++) s += mono[base + i * D + j];
      bd[i] = s / D;
    }
    const pre = new Float64Array(Ld + 1);
    for (let i = 0; i < Ld; i++) pre[i + 1] = pre[i] + bd[i] * bd[i];
    let bestJ = -1, bestC = -2;
    for (let j = 0; j + Md <= Ld; j++) {
      let s = 0;
      for (let i = 0; i < Md; i++) s += td[i] * bd[j + i];
      const be = pre[j + Md] - pre[j];
      const c = be > 0 ? s / Math.sqrt(tde * be) : 0;
      if (c > bestC) { bestC = c; bestJ = j; }
    }
    if (bestJ < 0) return null;

    // 2) refinamento amostra a amostra em volta do melhor ponto
    const kc = base + (bestJ + Md) * D - 1;
    let bestK = -1, best = -2, bestE = 0;
    for (let k = Math.max(lo, kc - 2 * D); k <= Math.min(hi, kc + 2 * D); k++) {
      let s = 0, be = 0;
      for (let i = 0; i < M; i++) {
        const b = mono[k - M + 1 + i];
        s += tpl[i] * b;
        be += b * b;
      }
      const c = be > 0 ? s / Math.sqrt(te * be) : 0;
      if (c > best) { best = c; bestK = k; bestE = be; }
    }
    if (bestK < 0 || best < 0.85) return null;
    return { pos: (bestK + 1) / sr, tA, level: Math.min(2, Math.sqrt(te / bestE)), corr: best };
  }

  // Começa a tocar o áudio da faixa antiga pela Web Audio, sincronizado com o player.
  // mode: 'auto'  → passagem suave player → buffer (o player ainda está tocando);
  //       'armed' → igual, mas a troca de faixa ainda não aconteceu (clique do usuário);
  //       'cut'   → o player está sendo cortado agora (troca manual sem aviso).
  // stopPos: posição no buffer onde o áudio antigo acaba (ou null = len a partir do início).
  function beginTail(v, g, buffer, endTime, mediaAt, mode, limits, info) {
    const estPos = buffer.duration - (endTime - mediaAt);
    const m = measureSync(g, buffer, estPos);
    const tA = m ? m.tA : ctx.currentTime;
    const pos = m ? m.pos : estPos;
    const level = m ? m.level : (v.muted ? 0 : v.volume);

    const now = ctx.currentTime;
    const when = now + (mode === 'cut' ? 0.005 : 0.02);
    const offset = pos + (when - tA);
    if (offset < 0 || offset > buffer.duration - 0.3) {
      log('áudio decodificado não cobre a posição atual');
      return false;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const tailGain = ctx.createGain();
    tailGain.gain.setValueAtTime(0, now);
    src.connect(tailGain).connect(ctx.destination);
    src.start(when, offset);

    const xfade = mode === 'cut' ? 0.004 : HANDOFF;
    tailGain.gain.setValueAtTime(0, when);
    tailGain.gain.linearRampToValueAtTime(level, when + xfade);
    const mg = g.gain.gain;
    if (typeof mg.cancelAndHoldAtTime === 'function') mg.cancelAndHoldAtTime(now);
    else mg.cancelScheduledValues(now);
    mg.setValueAtTime(1, mode === 'cut' ? now : when);
    mg.linearRampToValueAtTime(0, (mode === 'cut' ? now : when) + xfade);

    let tailEnd = Infinity;
    if (mode !== 'armed') {
      const stopPos = limits.stopPos != null ? limits.stopPos : offset + limits.len;
      const len = Math.max(0.05, Math.min(stopPos, buffer.duration) - offset);
      tailEnd = when + len;
      src.stop(tailEnd);
    }

    xf = Object.assign({
      v, g, src, tailGain, level,
      tailEnd,
      handoffEnd: when + xfade,
      armed: mode === 'armed',
      armedAt: now,
      phase: 'waiting',
      finishAt: 0,
    }, info);
    src.onended = () => { if (xf && xf.src === src && xf.phase === 'waiting') restoreMain(0.3); };

    log(m ? `sincronizado com o player: ajuste de ${((pos - estPos) * 1000).toFixed(1)} ms, ` +
            `correlação ${m.corr.toFixed(3)}, ganho ${level.toFixed(2)}`
          : 'sincronia por correlação indisponível (trecho baixo/silencioso); usando estimativa');
    return true;
  }

  function startAutoCrossfade(v, p, g, pr, key, N) {
    const repeat = repeatMode() === 'ONE';
    const stopPos = pr.buffer.duration - (pr.endTime - pr.audioEnd);
    // xf é criado ANTES de pular, para a troca não ser confundida com uma troca manual.
    const ok = beginTail(v, g, pr.buffer, pr.endTime, v.currentTime, 'auto', { stopPos },
                         { p, key, repeat, oldSrc: v.src, manual: false });
    prep = null;
    if (!ok) { warn('crossfade cancelado nesta faixa'); return; }
    const mine = xf;
    // Só troca de faixa depois que o player já foi silenciado: assim o corte não é ouvido.
    const delay = Math.max(0, (mine.handoffEnd - ctx.currentTime) * 1000) + 30;
    setTimeout(() => {
      if (xf !== mine) return;
      const how = goToNext(p);
      log(`crossfade iniciado (${N.toFixed(1)}s, curva ${settings.curve}, próxima via ${how})`);
    }, delay);
  }

  // Troca manual "armada": no clique (pointerdown) num controle que troca de faixa, a passagem
  // para o áudio decodificado já é feita, suave e sincronizada, antes de o player cortar.
  const TRACK_TARGETS = [
    '.next-button', '.previous-button',
    'ytmusic-responsive-list-item-renderer', 'ytmusic-two-row-item-renderer',
    'ytmusic-player-queue-item', 'ytmusic-play-button-renderer',
  ].join(',');

  function armManual() {
    if (xf || !settings.enabled || !settings.manual || !ctx || ctx.state !== 'running') return;
    const v = getVideo();
    const p = getPlayer();
    if (!v || !p || v.paused || v.seeking || isAdPlaying()) return;
    const g = graphs.get(v);
    const a = ahead;
    const vid = trackInfo(p).vid;
    if (!g || !a || !a.buffer || a.video !== v || a.vid !== vid) return;
    if (beginTail(v, g, a.buffer, a.endTime, v.currentTime, 'armed', {},
                  { p, key: vid, repeat: false, oldSrc: v.src, manual: true })) {
      log('troca manual armada no clique');
    }
  }

  function disarm(reason) {
    if (!xf || !xf.armed) return;
    // Volta para o player. Os dois estão sincronizados, então a volta também é inaudível
    // (a menos que o motivo seja um salto de posição, aí é só um fade bem curto).
    const now = ctx.currentTime;
    xf.armed = false;
    setGain(xf.tailGain.gain, 0, now, HANDOFF);
    restoreMain(HANDOFF);
    log(`troca manual desarmada (${reason})`);
  }

  window.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !(e.target instanceof Element) || !e.target.closest(TRACK_TARGETS)) return;
    try { armManual(); } catch (err) { warn('erro', err); }
  }, { capture: true, passive: true });

  // Chamado no instante em que o player vai trocar a fonte do <video> (antes do corte).
  function onSourceChange(v, mediaAt) {
    if (xf && xf.armed && xf.v === v) {
      // Já estava armada no clique: a faixa antiga continua pelo buffer, só falta limitar a duração.
      const now = ctx.currentTime;
      xf.armed = false;
      xf.tailEnd = now + settings.manualDuration;
      try { xf.src.stop(xf.tailEnd); } catch (_) { /* ignora */ }
      manualStamp = performance.now();
      ahead = null;
      prep = null;
      log(`troca manual em ${mediaAt.toFixed(2)}s; crossfade iniciado (sem corte)`);
      return;
    }
    if (xf || !settings.enabled || !settings.manual || !ctx) return;
    if (performance.now() - manualStamp < 500) return;
    if (!last || last.video !== v || !last.playing) return;
    if (ctx.currentTime - last.ctx > 0.5) return; // posição conhecida está velha demais
    const g = graphs.get(v);
    const a = ahead;
    if (!g || !a || !a.buffer || a.video !== v || a.vid !== last.vid) return;

    const p = getPlayer();
    if (!beginTail(v, g, a.buffer, a.endTime, mediaAt, 'cut', { len: settings.manualDuration },
                   { p, key: a.vid, repeat: false, oldSrc: v.src, manual: true })) return;
    manualStamp = performance.now();
    ahead = null;
    prep = null;
    log(`troca manual detectada em ${mediaAt.toFixed(2)}s; crossfade iniciado`);
  }

  // O player troca de faixa trocando a fonte do <video>. Interceptamos antes do corte,
  // quando currentTime ainda é a posição exata da faixa antiga.
  const isTracked = (el) => el instanceof HTMLVideoElement && el === (last && last.video);
  const srcDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src');
  if (srcDesc && srcDesc.set) {
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...srcDesc,
      set(value) {
        if (isTracked(this) && value !== this.src) {
          try { onSourceChange(this, this.currentTime); } catch (e) { warn('erro', e); }
        }
        return srcDesc.set.call(this, value);
      },
    });
  }
  const origLoad = HTMLMediaElement.prototype.load;
  HTMLMediaElement.prototype.load = function () {
    if (isTracked(this)) { try { onSourceChange(this, this.currentTime); } catch (e) { warn('erro', e); } }
    return origLoad.apply(this, arguments);
  };
  const origRemoveAttr = Element.prototype.removeAttribute;
  Element.prototype.removeAttribute = function (name) {
    if (isTracked(this) && String(name).toLowerCase() === 'src') {
      try { onSourceChange(this, this.currentTime); } catch (e) { warn('erro', e); }
    }
    return origRemoveAttr.apply(this, arguments);
  };
  // Plano B: se a troca vier por outro caminho, o evento 'emptied' ainda avisa
  // (aí a posição é estimada pela última leitura + tempo decorrido).
  document.addEventListener('emptied', (e) => {
    const v = e.target;
    if (!isTracked(v) || !last || !ctx) return;
    try { onSourceChange(v, last.media + (ctx.currentTime - last.ctx)); } catch (err) { warn('erro', err); }
  }, true);

  function restoreMain(ramp) {
    if (!xf) return;
    const now = ctx.currentTime;
    setGain(xf.g.gain.gain, 1, now, ramp);
    try { xf.src.stop(now + ramp + 0.05); } catch (_) { /* já parou */ }
    xf.phase = 'finishing';
    xf.finishAt = now + ramp + 0.1;
  }

  function updateCrossfade() {
    const now = ctx.currentTime;
    const { v } = xf;

    if (xf.armed) {
      if (v.seeking) disarm('salto de posição');
      else if (v.paused) disarm('pausado');
      else if (now - xf.armedAt > ARM_TIMEOUT) disarm('nenhuma troca de faixa');
      return;
    }

    if (xf.phase === 'waiting') {
      const tr = xf.p ? trackInfo(xf.p) : { vid: '', cur: v.currentTime };
      const changed = tr.vid !== xf.key || xf.repeat || (xf.manual && v.src !== xf.oldSrc);
      const newStarted = !v.paused && !isAdPlaying() && tr.cur > 0.02 && tr.cur < 5 && changed;
      if (newStarted && now > xf.handoffEnd) {
        const R = xf.tailEnd - now; // quanto ainda resta do áudio da faixa antiga
        if (R > 0.3) {
          const at = now + 0.01;
          const len = R - 0.01;
          setGain(xf.tailGain.gain, xf.level, now, 0.009);
          xf.tailGain.gain.setValueCurveAtTime(fadeCurve(xf.level, 0), at, len);
          setGain(xf.g.gain.gain, 0, now, 0.009);
          xf.g.gain.gain.setValueCurveAtTime(fadeCurve(0, 1), at, len);
          xf.phase = 'fading';
          xf.finishAt = now + R + 0.1;
          log(`próxima faixa começou; sobreposição de ${R.toFixed(2)}s`);
        } else {
          restoreMain(0.3);
        }
      } else if (now > xf.tailEnd + 0.5) {
        restoreMain(0.3); // próxima faixa não começou a tempo (fim da fila, rede lenta...)
      }
      return;
    }

    if (xf.phase === 'fading' && v.paused && now < xf.finishAt - 0.2) {
      // Usuário pausou no meio da transição: encerra o áudio antigo.
      setGain(xf.tailGain.gain, 0, now, 0.15);
      restoreMain(0.15);
      return;
    }

    if (now >= xf.finishAt) {
      try { xf.src.disconnect(); xf.tailGain.disconnect(); } catch (_) { /* ignora */ }
      setGain(xf.g.gain.gain, 1, now);
      log('crossfade concluído');
      xf = null;
    }
  }

  setInterval(() => {
    try { tick(); } catch (e) { warn('erro', e); }
  }, 100);

  log('carregado');
})();

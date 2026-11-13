// «Llanterna màgica»: the show runner — slides, transitions, slipping glass, sheet, sound and touch.
import { Projector } from './gl.js';
import { SEQUENCE } from './views.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#sheet');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const N = SEQUENCE.length;

let proj;
try { proj = new Projector(canvas); } catch (e) { $('#nogl').hidden = false; throw e; }

// ------------------------------------------------------------------ layout
let portrait = true, SW = 1024, SH = 1280, dpr = 1;
const S = {
  time: 0, lamp: 0, lampB: 0, on: 0, img: [0, 0.05, 0.2, 0.25], zoom: 1, panX: 0, panY: 0, push: 0, diss: 0, aspT: 1.25,
  shA: [0.47, 0.47, 0.1, 0.1], shB: [0.47, 0.47, 0.1, 0.1], shTA: 0, shTB: 0, slipA: [0, 0, 0, 0], slipB: [0, 0, 0, 0], piv: [0.5, 0.5, 0.5, 0.5],
  modeA: 0, modeB: 0, chromo: 0, look: 0, texA: null, texB: null, slipTexA: null, slipTexB: null,
};
function layout() {
  const w = innerWidth, h = innerHeight;
  dpr = Math.min(devicePixelRatio || 1, 1.75);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const A = w / h;
  const wasPortrait = portrait;
  portrait = A < 1.05;
  [SW, SH] = portrait ? [1024, 1280] : [1280, 960];
  S.aspT = SH / SW;
  let hx, hy, cy;
  if (portrait) { hx = Math.min(A * 0.47, 0.335 / S.aspT); hy = hx * S.aspT; cy = 0.025; }
  else { hy = Math.min(0.365, A * 0.46 * S.aspT); hx = hy / S.aspT; cy = 0.05; }
  S.img = [0, cy, hx, hy];
  return wasPortrait !== portrait;
}

// ------------------------------------------------------------------ painting service (worker, main-thread fallback)
const cache = new Map(); const inflight = new Map();
let worker = null, fallback = null;
function useFallback() { if (!fallback) fallback = import('./worker.js'); worker = null; }
try {
  if (location.search.includes('noworker')) throw 0;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => { const m = e.data; const f = inflight.get(m.key); if (!f) return; if (m.error) { console.warn(m.error); useFallback(); f.retry(); return; } f.done(m); };
  worker.onerror = () => { useFallback(); for (const f of inflight.values()) f.retry(); };
} catch { useFallback(); }
const keyOf = (i) => `${SEQUENCE[i].view.id}:${SEQUENCE[i].variant}:${SW}x${SH}`;
function ensure(i) {
  const key = keyOf(i);
  if (cache.has(key)) { const c = cache.get(key); cache.delete(key); cache.set(key, c); return Promise.resolve(c); }
  if (inflight.has(key)) return inflight.get(key).promise;
  const st = SEQUENCE[i];
  const job = { key, id: st.view.id, variant: st.variant === 'chromo' ? 'day' : st.variant, W: SW, H: SH };
  let res; const promise = new Promise((r) => (res = r));
  const f = {
    promise,
    done(m) {
      const entry = { key, tex: proj.texture(m.bmp || m.canvas), slipTex: (m.slip ? proj.texture(m.slip, true) : null), hits: m.hits, slipInfo: m.slipInfo, shape: m.shape, chromo: !!st.view.chromatrope };
      m.bmp?.close?.(); m.slip?.close?.();
      inflight.delete(key); cache.set(key, entry); evict(); res(entry);
    },
    async retry() {
      const mod = await fallback; const r = await mod.paintJob(job);
      f.done({ canvas: r.canvas, slip: r.slip, slipInfo: r.slipInfo, hits: r.hits, shape: r.shape });
    },
  };
  inflight.set(key, f);
  if (worker) worker.postMessage(job); else f.retry();
  return promise;
}
function evict() {
  while (cache.size > 5) {
    const [k, e] = cache.entries().next().value;
    if (e === entA || e === entB) { cache.delete(k); cache.set(k, e); if ([...cache.values()].every((x) => x === entA || x === entB)) break; continue; }
    proj.drop(e.tex); proj.drop(e.slipTex); cache.delete(k);
  }
}

// ------------------------------------------------------------------ show state
let cur = 0, entA = null, entB = null, anim = null, slipRun = null, slipDirToggle = {};
function shapeVec(sh) { return [sh.hw, sh.type === 'ellipse' ? sh.hh * S.aspT : sh.hh * S.aspT, sh.rt ?? 0, sh.rb ?? 0]; }
function setA(e) {
  entA = e; S.texA = e.tex; S.slipTexA = e.slipTex; S.shA = shapeVec(e.shape); S.shTA = e.shape.type === 'ellipse' ? 1 : 0; S.modeA = e.chromo ? 1 : 0;
  S.slipA = [0, 0, 0, e.slipInfo ? e.slipInfo.kind : 0]; S.piv[0] = e.slipInfo?.pivot[0] ?? 0.5; S.piv[1] = e.slipInfo?.pivot[1] ?? 0.5;
}
function setB(e) {
  entB = e; S.texB = e.tex; S.slipTexB = e.slipTex; S.shB = shapeVec(e.shape); S.shTB = e.shape.type === 'ellipse' ? 1 : 0; S.modeB = e.chromo ? 1 : 0;
  S.slipB = [0, 0, 0, e.slipInfo ? e.slipInfo.kind : 0]; S.piv[2] = e.slipInfo?.pivot[0] ?? 0.5; S.piv[3] = e.slipInfo?.pivot[1] ?? 0.5;
}
function updateCount() {
  const st = SEQUENCE[cur];
  $('#count').textContent = `vidre ${ROMAN[cur]} de ${ROMAN[N - 1]}`;
  $('#hint').textContent = st.view.slip ? 'llisca per canviar de vidre · mantén premut per moure el vidre lliscant' : 'llisca o toca per canviar de vidre';
}
function preload() { ensure((cur + 1) % N).then(() => ensure((cur + N - 1) % N)).then(() => ensure((cur + 2) % N)); }

let busy = false;
async function go(dir) {
  if (busy || anim) return;
  busy = true; closeCard();
  const j = (cur + dir + N) % N;
  const dissolve = SEQUENCE[j].view === SEQUENCE[cur].view;
  const e = await ensure(j);
  setB(e);
  anim = { type: dissolve ? 'diss' : 'push', dir, j, t0: S.time, dur: dissolve ? (reduce ? 1.2 : 3.2) : (reduce ? 0.45 : 0.85), clack2: false };
  slipRun = null; S.slipA[0] = S.slipA[1] = S.slipA[2] = 0;
  if (dissolve) audio.dissolve(); else audio.clack();
  busy = false;
}
function finish() {
  cur = anim.j; setA(entB); S.push = 0; S.diss = 0; anim = null; entB = null;
  S.zoom = 1; S.panX = 0; S.panY = 0; zoomT = 1; panT = [0, 0];
  updateCount(); preload();
}

// ------------------------------------------------------------------ the slipping glass
function startSlip() {
  const info = entA?.slipInfo; if (!info || anim || slipRun) return;
  const key = entA.key; const back = !!slipDirToggle[key]; slipDirToggle[key] = !back;
  slipRun = { t0: S.time, motion: info.motion, back, info };
  audio.lever();
}
const sstep = (x) => x * x * (3 - 2 * x);
function updateSlip() {
  if (!slipRun) return;
  const t = S.time - slipRun.t0, m = slipRun.motion, info = slipRun.info;
  let dx = 0, dy = 0, ang = 0, end = 0;
  if (m === 'sheep') {
    // ratchet: ten jerks of the lever
    const n = 10, per = 0.34; end = n * per + 0.2;
    const k = Math.min(n, t / per), i = Math.floor(k), f = k - i;
    let u = (i + sstep(Math.min(1, f / 0.4))) / n; u = Math.min(1, u);
    if (slipRun.back) u = 1 - u;
    dx = 0.24 * u; if (f < 0.05 && t < n * per) audio.tick();
  } else if (m === 'clouds') {
    end = 7; const u = sstep(Math.min(1, t / end));
    const off = (slipRun.back ? 1 - u : u) * -0.24; dx = off + Math.sin(t * 9) * 0.0008;
  } else if (m === 'train') {
    end = 7.5; const d = info.dir; const L = Math.hypot(d[0], d[1]); const ux = -d[0] / L, uy = -d[1] / L;
    let s;
    if (t < 4) s = sstep(t / 4) * 1.15; else s = -0.95 + sstep(Math.min(1, (t - 4) / 3.5)) * 0.95;
    s += Math.sin(t * 22) * 0.0012;
    dx = ux * s; dy = uy * s * (SW / SH);
    if ((t * 6 | 0) !== ((t - 1 / 60) * 6 | 0) && t < end) audio.tick(0.25);
  } else if (m === 'wave') {
    end = 3.6; const k = Math.floor(t * 7) / 7;
    ang = -0.55 * Math.abs(Math.sin(k * Math.PI * 1.6)) * (t < end - 0.3 ? 1 : 0);
    if ((t * 7 | 0) !== ((t - 1 / 60) * 7 | 0) && t < end) audio.tick(0.4);
  }
  S.slipA[0] = dx; S.slipA[1] = dy; S.slipA[2] = ang;
  if (t > end) {
    slipRun = null;
    if (m === 'train' || m === 'wave') { S.slipA[0] = S.slipA[1] = S.slipA[2] = 0; }
  }
}

// ------------------------------------------------------------------ sound: projector hum, clack of the carrier, lever ticks
const audio = (() => {
  let ctx = null, master = null, hum = null, muted = false;
  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
    // hum: mains-ish drone + whirr of the fan through a felt box
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = 0.7;
    hum = ctx.createGain(); hum.gain.value = 0; hum.connect(master); lp.connect(hum);
    for (const [f, a] of [[49, 0.5], [98, 0.28], [147, 0.1]]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = a * 0.05; o.connect(g); g.connect(lp); o.start(); }
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nb.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 3; }
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.6; const ng = ctx.createGain(); ng.gain.value = 0.05; ns.connect(bp); bp.connect(ng); ng.connect(hum); ns.start();
    hum.gain.setTargetAtTime(0.5, ctx.currentTime, 0.8);
  }
  function noiseBurst(t, dur, freq, q, gain) {
    const len = Math.max(1, Math.round(ctx.sampleRate * dur)); const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const s = ctx.createBufferSource(); s.buffer = buf; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; const g = ctx.createGain(); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(master); s.start(t);
  }
  function thump(t, f0, gain, dur) { const o = ctx.createOscillator(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.5, t + dur); const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02); }
  return {
    init,
    get muted() { return muted; },
    toggle() { muted = !muted; if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.05); return muted; },
    clack() { if (!ctx) return; const t = ctx.currentTime; noiseBurst(t, 0.05, 1800, 1.2, 0.9); thump(t, 140, 0.5, 0.09); noiseBurst(t + 0.09, 0.22, 900, 0.8, 0.12); noiseBurst(t + 0.62, 0.04, 2400, 1.5, 0.6); thump(t + 0.62, 180, 0.3, 0.06); },
    dissolve() { if (!ctx) return; const t = ctx.currentTime; noiseBurst(t, 0.03, 3000, 2, 0.25); noiseBurst(t + 0.05, 2.6, 700, 0.5, 0.05); },
    lever() { if (!ctx) return; const t = ctx.currentTime; noiseBurst(t, 0.03, 2600, 2, 0.4); },
    tick(a = 1) { if (!ctx) return; noiseBurst(ctx.currentTime, 0.015, 3200, 3, 0.18 * a); },
    crank(a) { if (!ctx || Math.random() > a) return; noiseBurst(ctx.currentTime, 0.01, 4200, 4, 0.05); },
    suspend() { ctx?.suspend(); }, resume() { if (ctx && !muted) ctx.resume(); },
  };
})();

// ------------------------------------------------------------------ the little programme card
const card = $('#card');
function closeCard() { card.classList.remove('on'); }
function openCard(p, x, y) {
  const desc = (p.desc || '').split(/(?<=\.)\s/)[0] || '';
  card.querySelector('h2').textContent = p.name;
  card.querySelector('.alt').textContent = p.alt ? `${Math.round(p.alt).toLocaleString('ca')} m d'altitud` : '';
  card.querySelector('p').textContent = desc;
  card.classList.add('on');
  const r = card.getBoundingClientRect();
  const cx = Math.max(12, Math.min(innerWidth - r.width - 12, x - r.width / 2));
  const cy = y - r.height - 24 > 60 ? y - r.height - 24 : Math.min(innerHeight - r.height - 12, y + 24);
  card.style.left = cx + 'px'; card.style.top = cy + 'px';
}
function screenToUV(x, y) {
  const qx = (x * dpr - canvas.width / 2) / canvas.height, qy = (canvas.height / 2 - y * dpr) / canvas.height;
  const wx = qx / S.zoom + S.panX, wy = qy / S.zoom + S.panY;
  const [cx, cy, hx, hy] = S.img;
  return [(wx - cx) / (2 * hx) + 0.5, 0.5 - (wy - cy) / (2 * hy), qx, qy];
}
function hitTest(x, y) {
  if (!entA || anim) return null;
  const [u, v] = screenToUV(x, y);
  const pad = 14 / (canvas.height / dpr * 2 * S.img[3] * S.zoom);
  let best = null, bd = 1e9;
  for (const h of entA.hits) {
    if (u > h.x0 - pad && u < h.x1 + pad && v > h.y0 - pad && v < h.y1 + pad) {
      const d = Math.abs(u - (h.x0 + h.x1) / 2) + Math.abs(v - (h.y0 + h.y1) / 2); if (d < bd) { bd = d; best = h; }
    }
  }
  return best;
}

// ------------------------------------------------------------------ touch / mouse
let zoomT = 1, panT = [0, 0];
const pts = new Map(); let gesture = null, lpTimer = 0;
function firstTouch() { audio.init(); $('#hint').classList.add('dim'); }
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); firstTouch();
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (pts.size === 1) {
    gesture = { x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, pan0: [S.panX, S.panY], long: false };
    clearTimeout(lpTimer); lpTimer = setTimeout(() => { if (gesture && !gesture.moved && pts.size === 1) { gesture.long = true; startSlip(); } }, 480);
  } else if (pts.size === 2) {
    clearTimeout(lpTimer);
    const [a, b] = [...pts.values()]; gesture = { pinch: true, d0: Math.hypot(a[0] - b[0], a[1] - b[1]), z0: zoomT, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], moved: true };
    const [, , qx, qy] = screenToUV(gesture.mid[0], gesture.mid[1]); gesture.w = [qx / S.zoom + S.panX, qy / S.zoom + S.panY];
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId) || !gesture) return;
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  if (gesture.pinch && pts.size >= 2) {
    const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    zoomT = Math.max(1, Math.min(4, gesture.z0 * d / gesture.d0));
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const [, , qx, qy] = screenToUV(mid[0], mid[1]);
    panT = clampPan([gesture.w[0] - qx / zoomT, gesture.w[1] - qy / zoomT], zoomT);
    return;
  }
  const dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0;
  if (Math.hypot(dx, dy) > 10) { gesture.moved = true; clearTimeout(lpTimer); }
  if (zoomT > 1.05 && gesture.moved) {
    const k = dpr / canvas.height / zoomT;
    panT = clampPan([gesture.pan0[0] - dx * k, gesture.pan0[1] + dy * k], zoomT);
  }
});
function endPointer(e) {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId); clearTimeout(lpTimer);
  if (!gesture) return;
  if (gesture.pinch) { if (pts.size === 0) gesture = null; return; }
  const dx = e.clientX - gesture.x0, dy = e.clientY - gesture.y0, dt = performance.now() - gesture.t0;
  const g = gesture; gesture = null;
  if (g.long) return;
  if (zoomT <= 1.05 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) { go(dx < 0 ? 1 : -1); return; }
  if (!g.moved && dt < 450) {
    if (S.look > 0.5) { setLook(false); return; }
    const h = hitTest(e.clientX, e.clientY);
    if (h) { openCard(h.p, e.clientX, e.clientY); audio.tick(0.6); return; }
    if (card.classList.contains('on')) { closeCard(); return; }
    if (zoomT > 1.05) return;
    go(e.clientX < innerWidth * 0.22 ? -1 : 1);
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const [, , qx, qy] = screenToUV(e.clientX, e.clientY); const w = [qx / S.zoom + S.panX, qy / S.zoom + S.panY];
  zoomT = Math.max(1, Math.min(4, zoomT * Math.exp(-e.deltaY * 0.0015)));
  panT = clampPan([w[0] - qx / zoomT, w[1] - qy / zoomT], zoomT);
}, { passive: false });
function clampPan(p, z) {
  if (z <= 1.001) return [0, 0];
  const [cx, cy, hx, hy] = S.img; const A = canvas.width / canvas.height;
  const mx = Math.max(0, hx * 1.05 - A / 2 / z), my = Math.max(0, hy * 1.05 - 0.5 / z);
  return [Math.max(cx - mx, Math.min(cx + mx, p[0])), Math.max(cy - my, Math.min(cy + my, p[1]))];
}
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === ' ') { firstTouch(); go(1); }
  else if (e.key === 'ArrowLeft') { firstTouch(); go(-1); }
  else if (e.key === 'Enter') { firstTouch(); startSlip(); }
});
$('#mute').addEventListener('click', () => { audio.init(); const m = audio.toggle(); $('#mute').classList.toggle('off', m); $('#mute').setAttribute('aria-label', m ? 'Activa el so' : 'Silencia'); });
let lookT = 0;
function setLook(on) { lookT = on ? 1 : 0; $('#look').classList.toggle('on', on); closeCard(); }
$('#look').addEventListener('click', () => { audio.init(); setLook(lookT < 0.5); });

// ------------------------------------------------------------------ frame loop
const fl = (t, s) => Math.sin(t * 7.3 + s) * 0.5 + Math.sin(t * 13.1 + s * 2) * 0.3 + Math.sin(t * 23.7 + s * 3) * 0.2;
let last = performance.now(), running = true, readyDone = false, dip = 0;
function frame(now) {
  if (!running) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now; S.time += dt;
  const t = S.time;
  // oil lamp: warm flicker and slow breathing; occasional little dips of the wick
  if (!reduce && Math.random() < dt * 0.15) dip = 0.08 + Math.random() * 0.08;
  dip *= Math.exp(-dt * 6);
  const flick = reduce ? 0 : fl(t, 0) * 0.03 - dip;
  const breath = reduce ? 0 : Math.sin(t * 0.6) * 0.018;
  S.on = Math.min(1, S.on + dt / 1.4);
  const onE = sstep(S.on);
  let lamp = onE * (1 + flick + breath), lampB = onE * (1 + (reduce ? 0 : fl(t, 3.1) * 0.03) + breath);
  if (anim) {
    const k = Math.min(1, (t - anim.t0) / anim.dur);
    if (anim.type === 'push') {
      // carrier: a little nudge, a firm push, overshoot against the stop, settle
      let p;
      if (k < 0.14) p = 0.025 * sstep(k / 0.14);
      else { const u = (k - 0.14) / 0.86; const c1 = 1.25, c3 = c1 + 1; p = 0.025 + 0.975 * (1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2)); }
      S.push = p * anim.dir;
      lamp *= 1 - 0.25 * Math.sin(Math.PI * k); lampB = lamp;
    } else {
      S.diss = sstep(k);
      lamp *= 1 - 0.1 * Math.sin(Math.PI * k);
    }
    if (k >= 1) finish();
  }
  updateSlip();
  if (S.modeA > 0.5 && !anim) { S.chromo += dt * (reduce ? 0.3 : 1.1); audio.crank(dt * 14); }
  else if (anim && (S.modeA > 0.5 || S.modeB > 0.5)) S.chromo += dt * 1.1;
  S.lamp = lamp; S.lampB = lampB;
  // zoom/pan easing
  const kz = 1 - Math.exp(-dt * 12);
  S.zoom += (zoomT - S.zoom) * kz; S.panX += (panT[0] - S.panX) * kz; S.panY += (panT[1] - S.panY) * kz;
  S.look += (lookT - S.look) * (1 - Math.exp(-dt * (reduce ? 20 : 3.2)));
  proj.draw(S);
  if (!readyDone && S.on >= 1) { readyDone = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { running = false; audio.suspend(); }
  else if (!running) { running = true; last = performance.now(); audio.resume(); requestAnimationFrame(frame); }
});
addEventListener('resize', async () => {
  const changed = layout();
  if (changed) { const e = await ensure(cur); setA(e); preload(); }
});

// ------------------------------------------------------------------ start
layout();
const q = new URLSearchParams(location.search);
cur = Math.max(0, Math.min(N - 1, +(q.get('vidre') || 1) - 1));
updateCount();
ensure(cur).then((e) => {
  setA(e); $('#wait').classList.add('gone');
  requestAnimationFrame(frame); preload();
});
function hitScreen(name) {
  const h = entA?.hits.find((x) => x.p.name === name); if (!h) return null;
  const u = (h.x0 + h.x1) / 2, v = (h.y0 + h.y1) / 2; const [cx, cy, hx, hy] = S.img;
  const wx = (u - 0.5) * 2 * hx + cx, wy = (0.5 - v) * 2 * hy + cy;
  const qx = (wx - S.panX) * S.zoom, qy = (wy - S.panY) * S.zoom;
  return [(qx * canvas.height + canvas.width / 2) / dpr, (canvas.height / 2 - qy * canvas.height) / dpr];
}
window.__llanterna = { go, startSlip, S, setLook, hitScreen, hitTest: (x, y) => hitTest(x, y)?.p.name, get card() { return card.className; }, seq: SEQUENCE, get cur() { return cur; }, get hits() { return entA?.hits.map((h) => h.p.name); } };

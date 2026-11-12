// Kamishibai: the paper theatre. Layout of the wooden stage, the opening doors, the cards
// pulled out of the frame by hand (with paper friction, a little bend and partial pulls),
// the caption on the back of each card, village notes and the final map.
import { EXAG, lonToX, latToY } from './terrain.js';
import { CARDS } from './cards.js';
import { hyoshigi, unlock, swish, tick, speak, hush, setSound, soundOn } from './audio.js';

const $ = (s) => document.querySelector(s);
const q = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const N = CARDS.length;
const DRAMATIC = new Set(['tren', 'estanys', 'nit']);

const butai = $('#butai'), win = $('#win'), stack = $('#stack'), note = $('#note');
let L = {}; // layout numbers

// ---------------- layout ----------------
function layout() {
  const vw = innerWidth, vh = innerHeight;
  const portrait = vw < 760 || vw / vh < 1.0;
  let bw;
  const ratio = (b) => { const fb = Math.round(b * 0.06), ww = b - 2 * fb, wh = ww * 0.75; return wh + 2 * fb; };
  // board + box + drawer + caption must fit
  bw = portrait ? Math.min(vw - 22, 560) : Math.min(vw * 0.52, 900);
  const capH = (b) => (portrait ? Math.max(150, Math.min(190, b * 0.46)) : 128);
  while (bw > 240 && (portrait ? 56 : 50) + bw * 0.13 + ratio(bw) + bw * 0.11 + 20 + capH(bw) > vh - 8) bw -= 4;
  bw = Math.round(bw);
  const fb = Math.round(bw * 0.06), ww = bw - 2 * fb, wh = Math.round(ww * 0.75), bh = wh + 2 * fb;
  L = { bw, fb, ww, wh, bh, portrait };
  const r = document.documentElement.style;
  r.setProperty('--bw', bw + 'px'); r.setProperty('--bh', bh + 'px'); r.setProperty('--fb', fb + 'px');
  r.setProperty('--ww', ww + 'px'); r.setProperty('--wh', wh + 'px');
  r.setProperty('--open', portrait ? '-166deg' : '-126deg');
  r.setProperty('--capS', Math.max(13.5, Math.min(17, bw * 0.039)) + 'px');
  r.setProperty('--capH', Math.max(14.5, Math.min(18, bw * 0.042)) + 'px');
  const used = bw * 0.13 + bh + bw * 0.11 + 20 + capH(bw);
  const top = portrait ? Math.max(52, Math.min(80, (vh - used) * 0.4)) : Math.max(48, Math.min(90, (vh - used) * 0.45));
  r.setProperty('--top', Math.round(top) + 'px');
  r.setProperty('--capGap', portrait ? '18px' : '14px');
  // the bicycle's rack sits right under the drawer
  const dr = $('#drawer');
  const bikeW = (bw * 1000) / 390;
  $('#bike').style.top = dr.offsetTop + dr.offsetHeight - (bikeW / 1000) * 6 + 'px';
  doorArt();
  paintBg();
}

// carved decoration of the doors: mountains, a sun, flowers, a border of little triangles
function doorArt() {
  const mk = (flip) => {
    const t = flip ? 'translate(100 0) scale(-1 1)' : '';
    const carve = (d, w = 2.2) => `<path d="${d}" fill="none" stroke="rgba(255,226,180,.55)" stroke-width="${w}" transform="translate(-0.8 -0.8)"/><path d="${d}" fill="none" stroke="rgba(70,30,10,.6)" stroke-width="${w}" transform="translate(0.9 0.9)"/>`;
    const fill = (d, c) => `<path d="${d}" fill="${c}"/>`;
    let tri = '';
    for (let i = 0; i < 8; i++) tri += `M${12 + i * 10} 12 l5 -6 l5 6 `;
    let tri2 = '';
    for (let i = 0; i < 8; i++) tri2 += `M${12 + i * 10} 128 l5 6 l5 -6 `;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" preserveAspectRatio="none"><g transform="${t}">
      ${carve('M8 8 H92 V132 H8 Z', 2.4)}${carve('M14 18 H86 V122 H14 Z', 1.6)}
      ${carve(tri, 1.2)}${carve(tri2, 1.2)}
      ${fill('M14 96 L34 62 L46 78 L60 52 L86 92 L86 122 L14 122 Z', 'rgba(70,30,10,.16)')}
      ${carve('M14 96 L34 62 L46 78 L60 52 L86 92', 2)}
      ${carve('M54 60 L60 52 L66 61', 1.4)}
      ${fill('M72 30 a9 9 0 1 0 0.1 0', 'rgba(255,215,140,.28)')}${carve('M72 30 a9 9 0 1 0 0.1 0', 1.6)}
      ${carve('M72 16 V12 M72 48 V44 M58 30 H54 M90 30 H86 M62 20 L59 17 M82 20 L85 17 M62 40 L59 43 M82 40 L85 43', 1.2)}
      ${carve('M26 112 q4 -10 0 -16 M26 104 q-6 -2 -8 -8 q6 0 8 8 M26 104 q6 -2 8 -8 q-6 0 -8 8', 1.3)}
      ${carve('M44 116 q2 -6 0 -10 M44 106 a3 3 0 1 0 0.1 0', 1.2)}
      ${carve('M64 116 q-2 -8 0 -12 M64 104 l-3 -4 h6 z', 1.2)}
      ${carve('M24 38 q6 -8 14 -4 q4 -8 12 -2 q6 -2 6 4 H24 z', 1.4)}
    </g></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  };
  const r = document.documentElement.style;
  r.setProperty('--doorsvg', mk(false)); r.setProperty('--doorsvgR', mk(true));
  // inside of the doors: a red lacquered panel with cream stencilled flowers
  let fl = '';
  for (let i = 0; i < 6; i++) { const y = 24 + i * 18, x = i % 2 ? 36 : 64; fl += `<g transform="translate(${x} ${y})" fill="#f6e2b8" opacity=".85"><circle r="2.4"/><circle cx="4" r="2.6"/><circle cx="-4" r="2.6"/><circle cy="4" r="2.6"/><circle cy="-4" r="2.6"/><circle r="1.6" fill="#e8b84a"/></g>`; }
  const inner = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 140" preserveAspectRatio="none"><rect x="10" y="10" width="80" height="120" rx="4" fill="#b8402e"/><rect x="14" y="14" width="72" height="112" rx="3" fill="none" stroke="#f6e2b8" stroke-width="1.2" stroke-dasharray="3 2"/>${fl}</svg>`;
  r.setProperty('--doorin', `url("data:image/svg+xml,${encodeURIComponent(inner)}")`);
}

// the village square at dusk behind the cart (painted once, blurred by CSS)
function paintBg() {
  const c = $('#bg'), s = 0.5, W = Math.ceil((innerWidth + 24) * s), H = Math.ceil((innerHeight + 24) * s);
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
  sky.addColorStop(0, '#2c3a7c'); sky.addColorStop(0.5, '#8a5a9a'); sky.addColorStop(0.85, '#f09a72'); sky.addColorStop(1, '#ffc88a');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  // far mountains
  g.fillStyle = '#7a5a9a';
  g.beginPath(); g.moveTo(0, H * 0.52); for (let x = 0; x <= W; x += W / 12) g.lineTo(x, H * (0.44 + 0.06 * Math.sin(x * 0.03) + 0.03 * Math.sin(x * 0.11))); g.lineTo(W, H); g.lineTo(0, H); g.fill();
  // houses round the square
  let seed = 3; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ground = H * 0.68;
  const house = (x, w, h, wall, roof) => {
    g.fillStyle = wall; g.fillRect(x, ground - h, w, h);
    g.fillStyle = roof; g.beginPath(); g.moveTo(x - 4, ground - h); g.lineTo(x + w / 2, ground - h - w * 0.32); g.lineTo(x + w + 4, ground - h); g.fill();
    for (let fl = 0; fl < Math.floor(h / 34); fl++) for (let i = 0; i < Math.floor(w / 26); i++) {
      g.fillStyle = R() < 0.65 ? '#ffd27a' : '#3a2a4a';
      g.fillRect(x + 8 + i * 26, ground - h + 12 + fl * 34, 10, 14);
    }
  };
  let x = -20;
  while (x < W + 20) {
    const w = 60 + R() * 70, h = 70 + R() * 60;
    if (Math.abs(x + w / 2 - W / 2) > W * 0.16 || W < 500) house(x, w, h, ['#c9a090', '#b88a80', '#d0a888', '#a88a98'][(R() * 4) | 0], '#8a3a3a');
    x += w + 4;
  }
  // bell tower behind
  g.fillStyle = '#9a7a8a'; g.fillRect(W / 2 - 22, ground - 230, 44, 230);
  g.fillStyle = '#6a3a3a'; g.beginPath(); g.moveTo(W / 2 - 28, ground - 230); g.lineTo(W / 2, ground - 275); g.lineTo(W / 2 + 28, ground - 230); g.fill();
  g.fillStyle = '#ffd27a'; g.fillRect(W / 2 - 8, ground - 200, 16, 20);
  // plane trees
  for (const tx of [W * 0.06, W * 0.94]) { g.fillStyle = '#2f5a4a'; for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(tx + (R() - 0.5) * 120, ground - 150 + (R() - 0.5) * 80, 50 + R() * 30, 0, 7); g.fill(); } g.fillStyle = '#5a4040'; g.fillRect(tx - 6, ground - 110, 12, 110); }
  // cobbled square
  const gr = g.createLinearGradient(0, ground, 0, H);
  gr.addColorStop(0, '#8a6a70'); gr.addColorStop(1, '#4a3a4a');
  g.fillStyle = gr; g.fillRect(0, ground, W, H - ground);
  for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(255,220,180,${0.05 + R() * 0.06})`; const yy = ground + Math.pow(R(), 0.8) * (H - ground); g.beginPath(); g.ellipse(R() * W, yy, 4 + (yy - ground) * 0.04, 2 + (yy - ground) * 0.015, 0, 0, 7); g.fill(); }
  // string of lanterns
  for (let k = 0; k < 2; k++) {
    const y0 = H * (0.2 + k * 0.1), sag = 40;
    for (let i = 0; i <= 26; i++) {
      const t = i / 26, xx = t * W, yy = y0 + sag * 4 * t * (1 - t);
      const gl = g.createRadialGradient(xx, yy, 0, xx, yy, 16);
      gl.addColorStop(0, 'rgba(255,214,130,0.9)'); gl.addColorStop(1, 'rgba(255,214,130,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(xx, yy, 16, 0, 7); g.fill();
      g.fillStyle = ['#ffcf6a', '#ff8a6a', '#fff0b0'][i % 3]; g.beginPath(); g.arc(xx, yy, 3.5, 0, 7); g.fill();
    }
  }
  // children sitting in front, as soft shapes
  for (let i = 0; i < 9; i++) {
    const cx = (i + 0.5) * W / 9 + (R() - 0.5) * 20, cy = H * 0.97;
    if (Math.abs(cx - W / 2) < W * 0.22) continue;
    g.fillStyle = ['#3a2a5a', '#5a2a3a', '#2a3a5a'][i % 3];
    g.beginPath(); g.ellipse(cx, cy, 26, 34, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(cx, cy - 44, 16, 0, 7); g.fill();
  }
}

// bicycle wheels: spokes, rim, tyre
function wheels() {
  for (const [id, cx] of [['wheelF', 150], ['wheelR', 780]]) {
    let s = `<circle cx="${cx}" cy="260" r="150" fill="none" stroke="url(#tyre)" stroke-width="22"/><circle cx="${cx}" cy="260" r="136" fill="none" stroke="#c9c2cc" stroke-width="5"/>`;
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; s += `<line x1="${cx}" y1="260" x2="${cx + Math.cos(a) * 134}" y2="${260 + Math.sin(a) * 134}" stroke="#d8d2dc" stroke-width="2"/>`; }
    s += `<circle cx="${cx}" cy="260" r="14" fill="#8a8494"/>`;
    $('#' + id).innerHTML = s;
  }
}

// ---------------- the cards ----------------
let T = null;
let busy = false;
const painted = new Array(N).fill(null); // {canvas, hits}
const wraps = new Array(N).fill(null);
function wrapFor(i) {
  if (wraps[i]) return wraps[i];
  const w = document.createElement('div'); w.className = 'card';
  const ph = document.createElement('div'); ph.className = 'placeholder'; ph.textContent = 'pintant la làmina…';
  w.appendChild(ph);
  const curl = document.createElement('div'); curl.className = 'curl'; w.appendChild(curl);
  wraps[i] = w; return w;
}
function cardSize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const cw = Math.min(1100, Math.max(560, Math.round(L.ww * dpr)));
  return [cw, Math.round(cw * 0.75)];
}
// cards are painted in a worker (fallback: on the main thread), one at a time, nearest first
const timings = [];
let worker = null, inflight = -1, mainPaint = null, firstShown = false;
function install(i, canvas, hits) {
  canvas.className = 'paint';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  painted[i] = { canvas, hits };
  const w = wrapFor(i);
  w.querySelector('.placeholder')?.remove();
  w.insertBefore(canvas, w.firstChild);
  if (i === cur && !firstShown) {
    firstShown = true;
    if (q.has('open') || q.has('card')) openShow(true);
    requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }));
  }
}
function sizeFor(i) {
  let [cw, ch] = cardSize();
  if (CARDS[i].kind === 'map') { cw = Math.min(2000, cw * 2); ch = Math.round(cw * 0.75); }
  return [cw, ch];
}
async function startPainter() {
  if (typeof OffscreenCanvas !== 'undefined' && 'transferToImageBitmap' in OffscreenCanvas.prototype && !q.has('noworker')) {
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        const { i, bmp, hits, error, ms } = e.data;
        timings[i] = ms;
        inflight = -1;
        if (error) { console.warn('worker failed, painting on the main thread', error); worker = null; pump(); return; }
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0); bmp.close?.();
        install(i, c, hits);
        pump();
      };
      worker.onerror = (e) => { console.warn('worker error', e.message); worker = null; inflight = -1; pump(); };
      pump();
      return;
    } catch (err) { worker = null; }
  }
  pump();
}
async function paintMain(i) {
  if (!mainPaint) {
    mainPaint = (async () => {
      const [{ Terrain: Tr }, cardsMod] = await Promise.all([import('./terrain.js'), import('./cards.js')]);
      const [t, pl] = await Promise.all([new Tr().load(), cardsMod.loadPlaces()]);
      return { t, pl, paintCard: cardsMod.paintCard };
    })();
  }
  const { t, pl, paintCard: pc } = await mainPaint;
  T = t;
  const [cw, ch] = sizeFor(i);
  const out = pc(t, pl, CARDS[i], cw, ch, L.ww);
  let c = out.canvas;
  if (!(c instanceof HTMLCanvasElement)) { const d = document.createElement('canvas'); d.width = cw; d.height = ch; d.getContext('2d').drawImage(c, 0, 0); c = d; }
  install(i, c, out.hits);
}
let want = [];
function paintNow(i) { if (!painted[i] && !want.includes(i)) want.unshift(i); pump(); }
function pump() {
  if (inflight >= 0) return;
  const order = [...want, cur, cur + 1, cur - 1, cur + 2, ...Array.from({ length: N }, (_, i) => i)].filter((i) => i >= 0 && i < N && !painted[i]);
  want = want.filter((i) => !painted[i]);
  if (!order.length) return;
  const i = order[0];
  inflight = i;
  if (worker) { const [w, h] = sizeFor(i); worker.postMessage({ i, w, h, cssW: L.ww }); }
  else setTimeout(() => { if (busy || anim) { inflight = -1; setTimeout(pump, 200); return; } paintMain(i).then(() => { inflight = -1; pump(); }); }, 30);
}
function scheduleIdle() { pump(); }

// ---------------- stack state & pulling ----------------
let cur = +(q.get('card') ?? 0) || 0;
let mode = null;   // 'f' pulling the front card out (forward) · 'b' sliding the previous card back in
let other = -1;    // card revealed (f) or coming in (b)
let pos = 0;       // f: 0 → -1 ; b: 0 → 1
let vel = 0, target = 0, anim = null, holdT = 0;

function setLayers() {
  stack.textContent = '';
  if (!mode) { stack.appendChild(wrapFor(cur)); styleCard(wrapFor(cur), 0, 0); return; }
  if (mode === 'f') { stack.appendChild(wrapFor(other)); stack.appendChild(wrapFor(cur)); styleCard(wrapFor(other), 0, 0); }
  else { stack.appendChild(wrapFor(cur)); stack.appendChild(wrapFor(other)); styleCard(wrapFor(cur), 0, 0); }
}
function styleCard(el, x, bend, edge) {
  el.style.transform = x || bend ? `translate3d(${x}px,0,0) perspective(${L.ww * 2.4}px) rotateY(${bend}deg)` : '';
  el.classList.toggle('moving', !!x && edge === 'f');
  el.classList.toggle('back-in', !!x && edge === 'b');
  const c = el.querySelector('.curl');
  if (c) {
    const a = Math.min(1, Math.abs(x) / (L.ww * 0.08));
    c.style.opacity = a;
    c.style.background = edge === 'b'
      ? 'linear-gradient(270deg, rgba(40,20,10,.35) 0%, rgba(255,250,235,.25) 3%, rgba(0,0,0,0) 14%)'
      : 'linear-gradient(90deg, rgba(40,20,10,.35) 0%, rgba(255,250,235,.25) 3%, rgba(0,0,0,0) 14%)';
  }
}
function draw() {
  if (!mode) return;
  const bend = Math.max(-9, Math.min(9, -vel * 160)) + (mode === 'f' ? -1 : 1) * 5 * Math.sin(Math.PI * Math.abs(pos));
  if (mode === 'f') { const el = wrapFor(cur); el.style.transformOrigin = '0% 50%'; styleCard(el, pos * L.ww, bend, 'f'); }
  else { const el = wrapFor(other); el.style.transformOrigin = '100% 50%'; styleCard(el, (pos - 1) * L.ww, bend, 'b'); }
}
function begin(m, o) {
  if (mode === m && other === o) return;
  mode = m; other = o; pos = 0; vel = 0;
  paintNow(o);
  setLayers(); draw();
  closeNote();
}
function finish() {
  // the pulled card has left: the revealed one becomes the front card
  if (mode === 'f' && pos <= -0.999) cur = other;
  if (mode === 'b' && pos >= 0.999) cur = other;
  mode = null; other = -1; pos = 0; vel = 0; target = 0;
  resetZoom();
  setLayers(); updateCaption();
  scheduleIdle();
}
// spring the card toward `target`; settle → maybe finish
function animate(onDone) {
  cancelAnimationFrame(anim);
  let last = performance.now(), vs = vel * 60;
  const k = reduced ? 900 : 110, c = 2 * Math.sqrt(k) * 0.92;
  const step = (now) => {
    const dt = Math.min(0.04, (now - last) / 1000); last = now;
    const acc = k * (target - pos) - c * vs;
    vs += acc * dt; pos += vs * dt;
    if (mode === 'f') pos = Math.max(-1, Math.min(0, pos)); else pos = Math.max(0, Math.min(1, pos));
    vel = vs / 60;
    draw();
    if (Math.abs(target - pos) < 0.0025 && Math.abs(vs) < 0.03) {
      pos = target; vel = 0; draw(); anim = null;
      if (Math.abs(pos) >= 0.999 || pos === 0) finish();
      onDone?.();
      return;
    }
    anim = requestAnimationFrame(step);
  };
  anim = requestAnimationFrame(step);
}
function goNext(dramatic = false) {
  if (mode === 'b') { target = 0; animate(); return; }
  if (!mode) { if (cur >= N - 1) { nudge(-1); return; } begin('f', cur + 1); }
  swish();
  const naka = dramatic && DRAMATIC.has(CARDS[other]?.id) && pos > -0.4 && !reduced;
  if (naka) { // stop half-way: the storyteller's pause before the reveal
    target = -0.5; animate(() => { holdT = setTimeout(() => { swish(0.3); target = -1; animate(); }, 750); });
  } else { target = -1; animate(); }
}
function goPrev() {
  if (mode === 'f') { target = 0; animate(); return; }
  if (!mode) { if (cur <= 0) { nudge(1); return; } begin('b', cur - 1); }
  swish(); target = 1; animate();
}
function jump(n) {
  if (n === cur || n < 0 || n >= N) return;
  clearTimeout(holdT); cancelAnimationFrame(anim); anim = null;
  if (mode) { mode = null; setLayers(); }
  if (n > cur) begin('f', n); else begin('b', n);
  swish(); target = mode === 'f' ? -1 : 1; animate();
}
function nudge(sgn) { // there is no card there: a small wobble
  const el = wrapFor(cur); el.style.transition = 'transform .18s'; el.style.transform = `translateX(${sgn * 10}px)`;
  setTimeout(() => { el.style.transform = ''; setTimeout(() => (el.style.transition = ''), 200); }, 180);
}

// ---------------- zooming into the map card ----------------
const zoom = { s: 1, tx: 0, ty: 0 };
const MAPI = CARDS.findIndex((c) => c.kind === 'map');
const isMap = () => CARDS[cur].kind === 'map' && !mode;
function applyZoom(smooth = true) {
  const c = painted[MAPI]?.canvas; if (!c) return;
  const max = 3.2;
  zoom.s = Math.max(1, Math.min(max, zoom.s));
  zoom.tx = Math.min(0, Math.max(L.ww * (1 - zoom.s), zoom.tx));
  zoom.ty = Math.min(0, Math.max(L.wh * (1 - zoom.s), zoom.ty));
  c.style.transformOrigin = '0 0';
  c.style.transition = smooth && !reduced ? 'transform .35s cubic-bezier(.3,.7,.3,1)' : 'none';
  c.style.transform = zoom.s === 1 ? '' : `translate(${zoom.tx}px,${zoom.ty}px) scale(${zoom.s})`;
}
function zoomAt(x, y, s) { // x,y in window css px
  const cx = (x - zoom.tx) / zoom.s, cy = (y - zoom.ty) / zoom.s;
  zoom.s = s; zoom.tx = x - cx * s; zoom.ty = y - cy * s;
  if (s === 1) { zoom.tx = 0; zoom.ty = 0; }
  applyZoom();
}
function resetZoom() { if (zoom.s !== 1) { zoom.s = 1; zoom.tx = zoom.ty = 0; applyZoom(false); } }
win.addEventListener('wheel', (e) => {
  if (!isMap()) return;
  e.preventDefault();
  const r = win.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, Math.max(1, Math.min(3.2, zoom.s * Math.exp(-e.deltaY * 0.0025))));
}, { passive: false });

// ---------------- pointer handling on the frame ----------------
let ptr = null;
win.addEventListener('pointerdown', (e) => {
  if (!butai.classList.contains('open')) return;
  if (e.target.closest('#note')) return;
  win.setPointerCapture(e.pointerId);
  clearTimeout(holdT); cancelAnimationFrame(anim); anim = null;
  ptr = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: performance.now(), moved: false, startPos: pos, startMode: mode, hist: [[performance.now(), e.clientX]], pan: isMap() && zoom.s > 1, tx: zoom.tx, ty: zoom.ty };
  busy = true;
});
win.addEventListener('pointermove', (e) => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x0;
  if (ptr.pan) { // drag the zoomed map around
    if (!ptr.moved && Math.hypot(dx, e.clientY - ptr.y0) < 7) return;
    ptr.moved = true; zoom.tx = ptr.tx + dx; zoom.ty = ptr.ty + (e.clientY - ptr.y0); applyZoom(false); return;
  }
  if (!ptr.moved && Math.abs(dx) < 7) return;
  if (!ptr.moved) {
    ptr.moved = true;
    if (!ptr.startMode) {
      if (dx < 0) { if (cur >= N - 1) { ptr.edge = true; } else begin('f', cur + 1); }
      else { if (cur <= 0) { ptr.edge = true; } else begin('b', cur - 1); }
      ptr.startPos = 0;
    }
  }
  if (ptr.edge) { const el = wrapFor(cur); el.style.transform = `translateX(${Math.tanh(dx / 120) * 14}px)`; return; }
  ptr.hist.push([performance.now(), e.clientX]); if (ptr.hist.length > 6) ptr.hist.shift();
  let t = ptr.startPos + dx / L.ww;
  t = mode === 'f' ? Math.max(-1, Math.min(0, t)) : Math.max(0, Math.min(1, t));
  // paper friction: the card follows the hand with a little lag
  const prev = pos;
  pos += (t - pos) * (reduced ? 1 : 0.55);
  vel = pos - prev;
  draw();
});
function endPtr(e) {
  if (!ptr || e.pointerId !== ptr.id) return;
  const p = ptr; ptr = null; busy = false;
  if (p.pan && p.moved) return;
  if (p.edge) { const el = wrapFor(cur); el.style.transition = 'transform .25s'; el.style.transform = ''; setTimeout(() => (el.style.transition = ''), 260); return; }
  if (!p.moved) {
    if (performance.now() - p.t0 < 500) tap(e.clientX, e.clientY);
    return;
  }
  const h = p.hist, v = h.length > 1 ? (h[h.length - 1][1] - h[0][1]) / Math.max(16, h[h.length - 1][0] - h[0][0]) : 0; // px/ms
  if (mode === 'f') {
    if (pos < -0.5 || v < -0.55) { target = -1; swish(0.3); }
    else if (pos > -0.07 || v > 0.55) target = 0;
    else target = pos; // a partial pull stays where the hand left it
  } else if (mode === 'b') {
    if (pos > 0.5 || v > 0.55) { target = 1; swish(0.3); }
    else if (pos < 0.07 || v < -0.55) target = 0;
    else target = pos;
  }
  vel = 0;
  animate();
  scheduleIdle();
}
win.addEventListener('pointerup', endPtr);
win.addEventListener('pointercancel', endPtr);

// ---------------- taps: villages, map, caption ----------------
function tap(cx, cy) {
  if (note && !note.hidden) { closeNote(); return; }
  if (mode) { goNext(); return; } // tap on a half-pulled card finishes the pull
  const card = painted[cur];
  const r = win.getBoundingClientRect();
  if (card) {
    const lx = (cx - r.left - zoom.tx) / zoom.s, ly = (cy - r.top - zoom.ty) / zoom.s;
    const sx = (lx / r.width) * card.canvas.width, sy = (ly / r.height) * card.canvas.height;
    const hit = card.hits.find((h) => sx >= h.x && sx <= h.x + h.w && sy >= h.y && sy <= h.y + h.h);
    if (hit) {
      tick();
      if (hit.spot) { resetZoom(); jump(hit.card); return; }
      if (hit.place && (zoom.s > 1 || CARDS[cur].kind !== 'map' || L.ww > 520)) { showNote(hit, cx - r.left, cy - r.top); return; }
    }
    if (CARDS[cur].kind === 'map') { tick(); zoomAt(cx - r.left, cy - r.top, zoom.s > 1 ? 1 : 2.6); return; }
  }
  // tap the frame: see and hear the caption
  const cap = $('#caption');
  cap.classList.remove('flash'); void cap.offsetWidth; cap.classList.add('flash');
  setTimeout(() => cap.classList.remove('flash'), 900);
  speak(CARDS[cur].text);
}
function realAlt(p) {
  if (p.altitude) return p.altitude;
  if (!T) return '—';
  const h = T.height(lonToX(p.coords[0]), latToY(p.coords[1]));
  return Math.round(1000 + (h - 1000) / EXAG);
}
function showNote(hit, x, y) {
  const p = hit.place;
  const first = (p.description || '').split(/(?<=\.)\s/)[0];
  note.innerHTML = '';
  const b = document.createElement('b'); b.textContent = p.name; note.appendChild(b);
  const a = document.createElement('span'); a.className = 'alt'; a.textContent = `${realAlt(p).toLocaleString('ca')} m d’altitud`; note.appendChild(a);
  const t = document.createElement('div'); t.textContent = first; note.appendChild(t);
  if (hit.card !== undefined && hit.card !== cur) {
    const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = `Mira la làmina ${hit.card} ›`;
    btn.addEventListener('click', (ev) => { ev.stopPropagation(); closeNote(); jump(hit.card); });
    note.appendChild(btn);
  }
  note.hidden = false;
  const nw = Math.min(L.ww * 0.74, 260);
  note.style.maxWidth = nw + 'px';
  note.style.left = Math.max(6, Math.min(L.ww - nw - 6, x - nw / 2)) + 'px';
  const nh = note.offsetHeight;
  note.style.top = (y > L.wh / 2 ? Math.max(6, y - nh - 14) : Math.min(L.wh - nh - 6, y + 14)) + 'px';
}
function closeNote() { if (note) note.hidden = true; }
note.addEventListener('pointerdown', (e) => e.stopPropagation());

// ---------------- caption ----------------
function updateCaption() {
  const c = CARDS[cur];
  $('#capN').textContent = c.kind === 'title' ? '✿' : c.kind === 'map' ? '✦' : cur;
  $('#capT').textContent = c.title;
  $('#capX').textContent = c.text;
  $('#prev').disabled = cur === 0; $('#next').disabled = cur === N - 1;
  [...$('#dots').children].forEach((d, i) => d.classList.toggle('on', i === cur));
  hush();
}
function buildDots() {
  const d = $('#dots'); d.textContent = '';
  for (let i = 0; i < N; i++) { const el = document.createElement('i'); el.title = CARDS[i].title; el.addEventListener('click', () => { if (butai.classList.contains('open')) jump(i); }); d.appendChild(el); }
}
$('#next').addEventListener('click', () => { if (!butai.classList.contains('open')) return openShow(); goNext(true); });
$('#prev').addEventListener('click', () => { if (butai.classList.contains('open')) goPrev(); });
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); if (!butai.classList.contains('open')) openShow(); else goNext(true); }
  if (e.key === 'ArrowLeft') goPrev();
  if (e.key === 'Escape') closeNote();
});
const snd = $('#snd');
snd.addEventListener('click', () => { setSound(!soundOn); snd.classList.toggle('off', !soundOn); if (!soundOn) hush(); else unlock(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); });

// ---------------- opening the doors ----------------
function openShow(instant = false) {
  if (butai.classList.contains('open')) return;
  if (!instant) hyoshigi();
  const go = () => butai.classList.add('open');
  if (instant || reduced) { butai.querySelectorAll('.door').forEach((d) => (d.style.transition = 'none')); go(); }
  else setTimeout(go, 1150);
}
butai.addEventListener('click', () => { if (!butai.classList.contains('open')) openShow(); });

// ---------------- boot ----------------
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { layout(); setLayers(); draw(); }, 120); });
wheels();
buildDots();
layout();
updateCaption();
setLayers();
startPainter();
// debug hooks for screenshots
window.__k = { timings, jump, goNext, goPrev, openShow, paintNow, get cur() { return cur; }, pull(p, m = 'f') { begin(m, m === 'f' ? cur + 1 : cur - 1); pos = p; draw(); } };

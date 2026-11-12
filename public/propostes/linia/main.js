// «Línia clara» — viewer. The drawing is rendered crisp to a canvas (Path2D with
// view culling); while a gesture is in flight the last bitmap is moved with a CSS
// transform and re-inked as soon as there is a spare moment.
import { buildScene, drawScene, SKY_TOP, LOD_S } from './scene.js';
import { INK } from './glyphs.js';
import { flyers, drawFlyers } from './sky.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage'), ink = $('ink'), cap = $('cap');
const lctx = ink.getContext('2d');
const DPR = Math.min(2, window.devicePixelRatio || 1);
// two bitmaps of the same drawing: a crisp one inked whenever the view rests, and a
// light one (half the pixel density, wide overscan) that keeps up while fingers move
const hi = { el: $('map'), dpr: DPR, margin: 0.16, drawn: null, ms: 30, at: 0 };
const lo = { el: $('lo'), dpr: Math.max(1, DPR / 2), margin: 0.42, drawn: null, ms: 15, at: 0 };
for (const L of [hi, lo]) L.ctx = L.el.getContext('2d', { alpha: false });

let S = null, vw = 0, vh = 0, sMin = 0.3, sMax = 7;
const view = { s: 0.5, x: 0, y: 0 }; // screen = (world − [x,y])·s
let moving = false, idleTimer = 0, raf = 0, selected = null;

function clampView() {
  view.s = Math.min(sMax, Math.max(sMin, view.s));
  const ww = vw / view.s, wh = vh / view.s;
  view.x = ww >= S.W ? (S.W - ww) / 2 : Math.min(S.W - ww, Math.max(0, view.x));
  view.y = Math.min(S.H - wh, Math.max(SKY_TOP, view.y));
}

function resize() {
  vw = stage.clientWidth; vh = stage.clientHeight;
  for (const L of [hi, lo]) { const w = Math.round(vw * (1 + 2 * L.margin)), h = Math.round(vh * (1 + 2 * L.margin)); L.w = w; L.h = h; L.el.width = Math.round(w * L.dpr); L.el.height = Math.round(h * L.dpr); L.el.style.width = w + 'px'; L.el.style.height = h + 'px'; L.drawn = null; }
  ink.width = Math.round(vw * DPR); ink.height = Math.round(vh * DPR); ink.style.width = vw + 'px'; ink.style.height = vh + 'px';
  if (!S) return;
  sMin = Math.max(vw / S.W, vh / (S.H - SKY_TOP));
  clampView(); frame();
}

function render(L) {
  const t0 = performance.now();
  const v = { s: view.s, x: view.x - (vw * L.margin) / view.s, y: view.y - (vh * L.margin) / view.s };
  drawScene(L.ctx, S, v, L.w, L.h, L.dpr);
  L.drawn = v; L.at = performance.now(); L.ms = L.at - t0;
  window.__linia = { ms: L.ms, s: view.s, hi: L === hi }; window.__rms?.push(L.ms);
}
const place = (L) => { const d = L.drawn; L.el.style.transform = `translate(${(d.x - view.x) * view.s}px,${(d.y - view.y) * view.s}px) scale(${view.s / d.s})`; };
function covers(L) { // does this bitmap still cover the viewport at a usable scale?
  const d = L.drawn; if (!d) return false; const k = view.s / d.s; if (k > 2.4 || k < 0.42) return false;
  const l = (d.x - view.x) * view.s, t = (d.y - view.y) * view.s;
  return l <= 0.5 && t <= 0.5 && l + L.w * k >= vw - 0.5 && t + L.h * k >= vh - 0.5;
}
const exact = (L) => L.drawn && L.drawn.s === view.s && Math.abs((L.drawn.x - view.x) * view.s + vw * L.margin) < 0.5 && Math.abs((L.drawn.y - view.y) * view.s + vh * L.margin) < 0.5;

function frame() {
  raf = 0; const now = performance.now();
  if (!moving) { if (!exact(hi)) render(hi); }
  let show = hi;
  if (moving && hi.drawn) {
    const kh = view.s / hi.drawn.s;
    if (!covers(hi) || kh > 1.6 || kh < 0.55) { // the crisp bitmap no longer serves: keep the light one current
      const kl = lo.drawn ? view.s / lo.drawn.s : 99;
      if ((!covers(lo) || kl > 1.45 || kl < 0.62) && now - lo.at > Math.max(100, lo.ms * 3)) render(lo);
      if (covers(lo) || (lo.drawn && !covers(hi))) show = lo;
    }
  }
  if (!show.drawn) { render(hi); show = hi; }
  place(show); show.el.style.visibility = 'visible'; (show === hi ? lo : hi).el.style.visibility = 'hidden';
  drawLabels();
}
const request = () => { if (!raf) raf = requestAnimationFrame(frame); };
function touchView() { clampView(); moving = true; clearTimeout(idleTimer); idleTimer = setTimeout(() => { moving = false; request(); }, 120); request(); }

// ---------------------------------------------------------------- lettering
const FONT = '"Avenir Next Condensed","DIN Condensed","Roboto Condensed","Arial Narrow","Helvetica Neue",sans-serif';
const boxes = []; let nBoxes = 0, flyersInView = true;
const T0 = performance.now(), clock = () => 40 + (performance.now() - T0) / 1000;
setInterval(() => { if (!document.hidden && flyersInView && S) request(); }, 84);
const fly = { bx: 0, by: 0, bs: 0, birds: [] };
const free = (x, y, w, h) => { for (let i = 0; i < nBoxes; i++) { const b = boxes[i]; if (x < b.x + b.w + 3 && x + w + 3 > b.x && y < b.y + b.h + 3 && y + h + 3 > b.y) return false; } return true; };
function drawLabels() {
  const c = lctx; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, vw, vh);
  const s = view.s, lod = s < LOD_S[0] ? 0 : s < LOD_S[1] ? 1 : 2;
  flyersInView = view.y < 60 && view.y + vh / s > SKY_TOP;
  if (flyersInView) { // balloon and birds live in world space, above the drawing
    const k = s * DPR; flyers(S.sky, S.W, clock(), fly);
    c.setTransform(k, 0, 0, k, -view.x * k, -view.y * k); drawFlyers(c, fly, (1.1 * Math.min(2.1, Math.max(0.78, Math.pow(s / 0.6, 0.36)))) / s); c.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  nBoxes = 0; c.textBaseline = 'middle'; c.textAlign = 'center'; c.lineJoin = 'miter';
  const minP = s >= 1.25 ? 1 : 2;
  for (const p of S.sorted) {
    const sel = p === selected; if (p.p < minP && !sel) continue;
    const sx = (p.x - view.x) * s, sy = (p.y - view.y) * s; if (sx < -80 || sx > vw + 80 || sy < -20 || sy > vh + 60) continue;
    const fs = p.p >= 4 ? 15 : p.p === 3 ? 12.5 : p.p === 2 ? 11 : 10;
    c.font = `${p.p >= 3 ? 700 : 600} ${fs}px ${FONT}`;
    let tw = p.tw; if (tw === undefined) p.tw = tw = c.measureText(p.N).width + p.N.length * 0.5;
    const bw = Math.ceil(tw + fs * 0.9), bh = Math.round(fs * 1.5), bx = Math.round(sx - bw / 2);
    // caption above the village; if that spot is taken, below it
    let by = Math.round(sy - p.top[lod] * s - bh - 5), below = false;
    if (!free(bx, by, bw, bh)) { const alt = Math.round(sy + p.top[lod] * 0.4 * s + 8), ok = p.p >= 2 && free(bx, alt, bw, bh); if (ok) { by = alt; below = true; } else if (!sel) continue; }
    let b = boxes[nBoxes]; if (!b) boxes[nBoxes] = b = { x: 0, y: 0, w: 0, h: 0, p: null }; nBoxes++; b.x = bx; b.y = by; b.w = bw; b.h = bh; b.p = p;
    // flat paper box, thin ink border, hard offset shadow and a small tail pointing at the place
    const ty = below ? by + 0.5 : by + bh - 0.5, td = below ? -1 : 1;
    c.fillStyle = INK; c.fillRect(bx + 1.5, by + 2, bw, bh);
    c.beginPath(); c.moveTo(sx - 4, ty); c.lineTo(sx, ty + 5.5 * td); c.lineTo(sx + 4, ty); c.closePath(); c.fill();
    c.fillStyle = sel ? '#ffe566' : p.p >= 4 ? '#fff3b0' : '#ffffff'; c.fillRect(bx, by, bw, bh);
    c.strokeStyle = INK; c.lineWidth = p.p >= 3 ? 1.5 : 1.1; c.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    c.beginPath(); c.moveTo(sx - 3, ty - 0.5 * td); c.lineTo(sx, ty + 3.5 * td); c.lineTo(sx + 3, ty - 0.5 * td); c.closePath(); c.fill();
    c.fillStyle = INK; if ('letterSpacing' in c) c.letterSpacing = '0.5px';
    c.fillText(p.N, bx + bw / 2 + 0.25, by + bh / 2 + 0.5);
  }
}

function pick(x, y) {
  for (let i = nBoxes - 1; i >= 0; i--) { const b = boxes[i]; if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 8) return b.p; }
  let best = null, bd = 26; const lod = view.s < LOD_S[0] ? 0 : view.s < LOD_S[1] ? 1 : 2;
  for (const p of S.places) { const d = Math.hypot((p.x - view.x) * view.s - x, (p.y - p.top[lod] * 0.4 - view.y) * view.s - y); if (d < bd) { bd = d; best = p; } }
  return best;
}

function showCaption(p) {
  selected = p;
  if (!p) { cap.hidden = true; request(); return; }
  const alt = new Intl.NumberFormat('ca').format(p.a) + ' m';
  const first = ((p.d || '').match(/^.*?[.!?](?=\s|$)/) || [p.d || ''])[0];
  cap.querySelector('h2').textContent = p.n;
  cap.querySelector('.alt').textContent = (p.ax ? '≈ ' : '') + alt + (p.m && p.m !== p.n ? ' · ' + p.m : '');
  cap.querySelector('p').textContent = first;
  cap.hidden = false; request();
}

// ---------------------------------------------------------------- gestures
const pts = new Map(); let pinch = null, vel = { x: 0, y: 0 }, lastMove = 0, inertia = 0, tapStart = null, lastTap = 0, anim = 0;
const stop = () => { cancelAnimationFrame(inertia); inertia = 0; cancelAnimationFrame(anim); anim = 0; };
function zoomAbout(cx, cy, k) { const wx = view.x + cx / view.s, wy = view.y + cy / view.s; view.s = Math.min(sMax, Math.max(sMin, view.s * k)); view.x = wx - cx / view.s; view.y = wy - cy / view.s; touchView(); }
function animateZoom(cx, cy, k) { stop(); const s0 = view.s, s1 = Math.min(sMax, Math.max(sMin, s0 * k)), t0 = performance.now(); const step = (t) => { const u = Math.min(1, (t - t0) / 320), e = 1 - Math.pow(1 - u, 3), target = s0 * Math.pow(s1 / s0, e); zoomAbout(cx, cy, target / view.s); anim = u < 1 ? requestAnimationFrame(step) : 0; }; anim = requestAnimationFrame(step); }

stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('a,button,#cap')) return;
  try { stage.setPointerCapture(e.pointerId); } catch {} stop(); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 1) { tapStart = { x: e.clientX, y: e.clientY, t: performance.now() }; vel = { x: 0, y: 0 }; lastMove = performance.now(); }
  else { tapStart = null; const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
});
stage.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pts.size === 1) {
    if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 7) tapStart = null;
    view.x -= dx / view.s; view.y -= dy / view.s;
    const now = performance.now(), dt = Math.max(1, now - lastMove); lastMove = now;
    vel.x = vel.x * 0.6 + (dx / dt) * 0.4; vel.y = vel.y * 0.6 + (dy / dt) * 0.4; touchView();
  } else if (pts.size === 2 && pinch) {
    const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    view.x -= (cx - pinch.cx) / view.s; view.y -= (cy - pinch.cy) / view.s; // pan with the midpoint
    zoomAbout(cx, cy, d / Math.max(1, pinch.d)); pinch.d = d; pinch.cx = cx; pinch.cy = cy;
  }
});
const up = (e) => {
  if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId);
  if (pts.size === 1) { pinch = null; vel = { x: 0, y: 0 }; lastMove = performance.now(); return; }
  if (pts.size) return;
  const now = performance.now();
  if (tapStart && now - tapStart.t < 350) {
    const x = e.clientX, y = e.clientY;
    if (now - lastTap < 320) { lastTap = 0; animateZoom(x, y, 2); return; }
    lastTap = now; showCaption(pick(x, y)); return;
  }
  if (now - lastMove < 60 && Math.hypot(vel.x, vel.y) > 0.08) { // inertia
    let t = now; const glide = (n) => { const dt = Math.min(40, n - t); t = n; view.x -= (vel.x * dt) / view.s; view.y -= (vel.y * dt) / view.s; const f = Math.pow(0.996, dt); vel.x *= f; vel.y *= f; touchView(); inertia = Math.hypot(vel.x, vel.y) > 0.02 ? requestAnimationFrame(glide) : 0; };
    inertia = requestAnimationFrame(glide);
  }
};
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
stage.addEventListener('wheel', (e) => { e.preventDefault(); stop(); const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0022) * (e.deltaMode === 1 ? 18 : 1)); zoomAbout(e.clientX, e.clientY, k); }, { passive: false });
stage.addEventListener('dblclick', (e) => e.preventDefault());
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
cap.querySelector('button').addEventListener('click', () => showCaption(null));
addEventListener('keydown', (e) => { if (e.key === 'Escape') showCaption(null); if (e.key === '+' || e.key === '=') animateZoom(vw / 2, vh / 2, 1.6); if (e.key === '-') animateZoom(vw / 2, vh / 2, 1 / 1.6); });
addEventListener('resize', resize);
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

// ---------------------------------------------------------------- start
const D = await (await fetch('linia.json')).json();
S = buildScene(D);
for (const p of S.places) p.N = p.n.toLocaleUpperCase('ca');
S.sorted = [...S.places].sort((a, b) => b.p - a.p || (b.k === 'village') - (a.k === 'village') || a.y - b.y);
vw = stage.clientWidth; vh = stage.clientHeight; sMin = Math.max(vw / S.W, vh / (S.H - SKY_TOP));
{ // opening view: the heart of the valley, Puigcerdà a little right of centre, sky above
  const pc = S.places.find((p) => p.p >= 4), wide = vw > vh;
  view.s = wide ? sMin : Math.max(sMin, Math.min(0.6, vh / 1500));
  view.x = pc.x - (vw / view.s) * 0.56; view.y = wide ? S.H : pc.y - (vh / view.s) * 0.62;
}
resize();
document.documentElement.dataset.ready = 'true';
window.__places = S.places; window.__render = () => render(hi); window.__boxes = () => boxes.slice(0, nBoxes); window.__view = view; window.__go = (s, x, y) => { view.s = s; view.x = x - vw / s / 2; view.y = y - vh / s / 2; touchView(); };

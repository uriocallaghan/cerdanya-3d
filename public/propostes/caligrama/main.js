// Cal·ligrama — view, interaction and the zoom-to-read level of detail.
import { Engine, drawItems } from './typeset.js';
import { LEX } from './lexicon.js';

const PAPER = '#fbf7ee';
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const hint = document.getElementById('hint');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let DPR = Math.min(2, window.devicePixelRatio || 1);

// ---------------------------------------------------------------- data
const [meta, field] = await Promise.all([
  fetch('./meta.json').then((r) => r.json()),
  fetch('./field.webp').then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
]);
const fc = document.createElement('canvas'); fc.width = field.width; fc.height = field.height;
const fx = fc.getContext('2d', { willReadFrequently: true }); fx.drawImage(field, 0, 0);
const px = fx.getImageData(0, 0, fc.width, fc.height).data;
const N = fc.width * fc.height, CL = new Uint8Array(N), LI = new Uint8Array(N), DI = new Uint8Array(N);
for (let i = 0; i < N; i++) { CL[i] = px[i * 4]; LI[i] = px[i * 4 + 1]; DI[i] = px[i * 4 + 2]; }
const eng = new Engine(meta, CL, LI, DI);
const WB = { x0: -30, y0: -eng.SKYH - 20, x1: meta.W + 30, y1: meta.H + 24 }; // world bounds

// ---------------------------------------------------------------- view
let vw = innerWidth, vh = innerHeight;
const cam = { x: 0, y: 0, z: 1 };
let zBase = 1, f0 = 3.4, zMin = 0.2, zMax = 8;
function frameInitial() {
  vw = innerWidth; vh = innerHeight;
  const portrait = vw / vh < 0.85;
  const fitZ = Math.min((vw * 0.97) / (WB.x1 - WB.x0), (vh * 0.86) / (WB.y1 - WB.y0));
  zMin = Math.min(fitZ, vw / (WB.x1 - WB.x0)) * 0.92;
  if (portrait) {
    cam.z = Math.max(fitZ, Math.min(vw / 575, (vh - 150) / (WB.y1 + eng.SKYH - 40)));
    cam.x = Math.min(WB.x1 - vw / 2 / cam.z, 775);
    cam.y = (-eng.SKYH + 20) + (vh / 2 - 128) / cam.z; // the sky starts under the title
  } else { cam.z = fitZ; cam.x = (WB.x0 + WB.x1) / 2; cam.y = (WB.y0 + WB.y1) / 2 + 12 / fitZ; }
  zBase = cam.z;
  f0 = 3.35 * Math.min(1.55, Math.max(1, Math.pow((vw * vh) / (390 * 844), 0.3)));
  zMax = zBase * 10;
}
const fsFor = (z) => Math.min(17, f0 * Math.pow(Math.max(1, z / zBase), 0.74));

// ---------------------------------------------------------------- layers
let base = null; // {canvas, z, ox, oy}
let detail = null, prevDetail = null, fadeT0 = 0;
function makeLayer(z, ox, oy, w, h, fs, rel) {
  const res = eng.typeset({ z, ox, oy, w, h, fs, rel });
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * DPR); cv.height = Math.ceil(h * DPR);
  const c2 = cv.getContext('2d');
  drawItems(c2, res.items, DPR);
  return { canvas: cv, z, ox, oy, w, h, hits: res.hits, n: res.items.length, ms: res.ms, tm: res.tm, segre: eng.segreSize };
}
function buildBase() {
  const z = zBase; const w = (WB.x1 - WB.x0) * z, h = (WB.y1 - WB.y0) * z;
  const t0 = performance.now();
  base = makeLayer(z, WB.x0, WB.y0, w, h, f0, 1);
  base.total = performance.now() - t0;
  window.__cal = { base: { n: base.n, ms: Math.round(base.ms), total: Math.round(base.total), tm: base.tm } };
}

// paper grain (procedural)
const grain = (() => {
  const g = document.createElement('canvas'); g.width = g.height = 160; const c = g.getContext('2d');
  const id = c.createImageData(160, 160); let s = 9;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 160 * 160; i++) { const v = 200 + r() * 55; id.data[i * 4] = v; id.data[i * 4 + 1] = v * 0.98; id.data[i * 4 + 2] = v * 0.93; id.data[i * 4 + 3] = r() < 0.5 ? 26 : 10; }
  c.putImageData(id, 0, 0);
  c.globalAlpha = 0.07; c.strokeStyle = '#8a7a60'; c.lineWidth = 0.6;
  for (let k = 0; k < 40; k++) { c.beginPath(); let x = r() * 160, y = r() * 160; c.moveTo(x, y); for (let j = 0; j < 4; j++) { x += (r() - 0.5) * 18; y += (r() - 0.5) * 18; c.lineTo(x, y); } c.stroke(); }
  return ctx.createPattern(g, 'repeat');
})();

// ---------------------------------------------------------------- render
let dirty = true, raf = 0;
const req = () => { dirty = true; if (!raf) raf = requestAnimationFrame(frame); };
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(innerWidth * DPR); canvas.height = Math.round(innerHeight * DPR);
  vw = innerWidth; vh = innerHeight;
}
function layerRect(L) { // screen rect (css px) where a layer lands
  const s = cam.z / L.z;
  return [(L.ox - cam.x) * cam.z + vw / 2, (L.oy - cam.y) * cam.z + vh / 2, L.w * s, L.h * s];
}
function drawLayer(L, alpha = 1) {
  const [x, y, w, h] = layerRect(L);
  ctx.globalAlpha = alpha;
  ctx.drawImage(L.canvas, x * DPR, y * DPR, w * DPR, h * DPR);
  ctx.globalAlpha = 1;
}
function covers(L) { const [x, y, w, h] = layerRect(L); return x <= 0.5 && y <= 0.5 && x + w >= vw - 0.5 && y + h >= vh - 0.5; }
function paperRect(L, alpha) { const [x, y, w, h] = layerRect(L); ctx.globalAlpha = alpha; ctx.fillStyle = PAPER; ctx.fillRect(x * DPR, y * DPR, w * DPR, h * DPR); ctx.globalAlpha = 1; }

let lastT = performance.now();
function frame(t) {
  raf = 0;
  const dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  let again = stepInertia(dt) | stepAnim(t);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const fade = detail ? Math.min(1, (t - fadeT0) / 320) : 1;
  if (fade < 1) again = true;
  const detailFull = detail && fade >= 1 && covers(detail);
  if (!detailFull) {
    if (base) drawLayer(base);
    if (prevDetail && fade < 1) { paperRect(prevDetail, 1); drawLayer(prevDetail); }
  }
  if (detail) { paperRect(detail, fade); drawLayer(detail, fade); }
  if (reading) again = drawReading(dt) || again;
  if (sel) again = drawSelection(t) || again;
  // grain on top, very light
  ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.55;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.fillStyle = grain; ctx.fillRect(0, 0, vw, vh);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (again && !document.hidden) raf = requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- level of detail: re-typeset when the gesture settles
let settleTimer = 0, interacting = false;
function scheduleSettle(ms = 200) { clearTimeout(settleTimer); settleTimer = setTimeout(settle, ms); }
function settle() {
  if (interacting || inertia.active || anim) { scheduleSettle(150); return; }
  const rel = cam.z / zBase;
  if (Math.abs(Math.log(rel)) < 0.1 && !detail) return;
  if (detail && Math.abs(detail.z - cam.z) / cam.z < 0.02 && covers(detail)) return;
  if (Math.abs(Math.log(rel)) < 0.1) { // back at the overview scale: the base layer is the right one
    prevDetail = detail; detail = null; req(); return;
  }
  const ox = cam.x - vw / 2 / cam.z, oy = cam.y - vh / 2 / cam.z;
  const L = makeLayer(cam.z, ox, oy, vw, vh, fsFor(cam.z), rel);
  window.__cal.detail = { n: L.n, ms: Math.round(L.ms), tm: L.tm, fs: fsFor(cam.z) };
  prevDetail = detail; detail = L; fadeT0 = performance.now();
  if (reading) prepareReading();
  req();
}

// ---------------------------------------------------------------- camera helpers
function clampCam() {
  cam.z = Math.max(zMin, Math.min(zMax, cam.z));
  const hw = vw / 2 / cam.z, hh = vh / 2 / cam.z;
  const mx = Math.max(0, hw - (WB.x1 - WB.x0) / 2), my = Math.max(0, hh - (WB.y1 - WB.y0) / 2);
  cam.x = Math.max(WB.x0 + hw - mx - hw * 0.6, Math.min(WB.x1 - hw + mx + hw * 0.6, cam.x));
  cam.y = Math.max(WB.y0 + hh - my - hh * 0.5, Math.min(WB.y1 - hh + my + hh * 0.5, cam.y));
}
function zoomAt(sx, sy, k) {
  const wx = cam.x + (sx - vw / 2) / cam.z, wy = cam.y + (sy - vh / 2) / cam.z;
  cam.z = Math.max(zMin, Math.min(zMax, cam.z * k));
  cam.x = wx - (sx - vw / 2) / cam.z; cam.y = wy - (sy - vh / 2) / cam.z;
  clampCam();
}
const inertia = { active: false, vx: 0, vy: 0 };
function stepInertia(dt) {
  if (!inertia.active) return false;
  cam.x -= (inertia.vx * dt) / cam.z; cam.y -= (inertia.vy * dt) / cam.z;
  const k = Math.exp(-dt * 4.2); inertia.vx *= k; inertia.vy *= k;
  clampCam();
  if (Math.hypot(inertia.vx, inertia.vy) < 12) { inertia.active = false; scheduleSettle(); return false; }
  return true;
}
let anim = null; // {t0, dur, from:{x,y,z}, to:{x,y,z}}
function flyTo(x, y, z, dur = 520) { anim = { t0: performance.now(), dur: reduced ? 1 : dur, from: { ...cam }, to: { x, y, z } }; req(); }
function stepAnim(t) {
  if (!anim) return false;
  let u = Math.min(1, (t - anim.t0) / anim.dur); const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  const lz = Math.log(anim.from.z) + (Math.log(anim.to.z) - Math.log(anim.from.z)) * e;
  cam.z = Math.exp(lz); cam.x = anim.from.x + (anim.to.x - anim.from.x) * e; cam.y = anim.from.y + (anim.to.y - anim.from.y) * e;
  clampCam();
  if (u >= 1) { anim = null; scheduleSettle(60); return false; }
  return true;
}

// ---------------------------------------------------------------- input
const ptrs = new Map();
let tapStart = null, lastTap = null, pinch = null, lastMove = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  inertia.active = false; anim = null; interacting = true; clearTimeout(settleTimer);
  canvas.classList.add('drag');
  if (ptrs.size === 1) { tapStart = { x: e.clientX, y: e.clientY, t: performance.now() }; lastMove = { x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 }; }
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; tapStart = null; }
  hideHint();
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  const p = ptrs.get(e.pointerId); const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 1) {
    if (tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 7) tapStart = null;
    cam.x -= dx / cam.z; cam.y -= dy / cam.z; clampCam();
    const now = performance.now(), ddt = Math.max(1, now - lastMove.t);
    lastMove.vx = lastMove.vx * 0.6 + (dx / ddt) * 1000 * 0.4; lastMove.vy = lastMove.vy * 0.6 + (dy / ddt) * 1000 * 0.4; lastMove.t = now;
  } else if (ptrs.size === 2 && pinch) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    cam.x -= (mx - pinch.mx) / cam.z; cam.y -= (my - pinch.my) / cam.z;
    zoomAt(mx, my, d / pinch.d); pinch = { d, mx, my };
  }
  req();
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size === 1) { const [a] = [...ptrs.values()]; pinch = null; lastMove = { x: a.x, y: a.y, t: performance.now(), vx: 0, vy: 0 }; return; }
  if (ptrs.size) return;
  interacting = false; canvas.classList.remove('drag'); pinch = null;
  const now = performance.now();
  if (tapStart && now - tapStart.t < 350) {
    const x = e.clientX, y = e.clientY;
    if (lastTap && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) { lastTap = null; doubleTap(x, y); }
    else { lastTap = { x, y, t: now }; tap(x, y); }
  } else if (lastMove && now - lastMove.t < 80 && Math.hypot(lastMove.vx, lastMove.vy) > 60 && !reduced) {
    inertia.vx = lastMove.vx; inertia.vy = lastMove.vy; inertia.active = true; req();
  }
  tapStart = null;
  scheduleSettle();
}
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); hideHint();
  const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
  zoomAt(e.clientX, e.clientY, k); req(); scheduleSettle(260);
}, { passive: false });
addEventListener('gesturestart', (e) => e.preventDefault());
function doubleTap(x, y) {
  const k = cam.z > zBase * 5 ? 1 / 3 : 2.2;
  const wx = cam.x + (x - vw / 2) / cam.z, wy = cam.y + (y - vh / 2) / cam.z;
  const nz = Math.max(zMin, Math.min(zMax, cam.z * k));
  flyTo(wx - (x - vw / 2) / nz, wy - (y - vh / 2) / nz, nz);
}
let hintOff = false;
function hideHint() { if (!hintOff) { hintOff = true; hint.classList.add('off'); } }

// ---------------------------------------------------------------- tapping a village
let sel = null; // {p, t0, layout}
function tap(x, y) {
  const wx = cam.x + (x - vw / 2) / cam.z, wy = cam.y + (y - vh / 2) / cam.z;
  const rel = cam.z / zBase, minPr = rel < 1.7 ? 2 : rel < 3.2 ? 1 : 0;
  let best = null, bd = 1e9;
  for (const p of eng.places) {
    if (p.pr < Math.max(1, minPr)) continue;
    const d = Math.hypot(p.x - wx, p.y - wy) * cam.z; // screen px
    if (d < bd) { bd = d; best = p; }
  }
  if (best && bd < 30) { sel = { p: best, t0: performance.now() }; req(); }
  else if (sel) { sel = null; req(); }
}
const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif';
function drawSelection(t) {
  const { p } = sel; const u = reduced ? 1 : Math.min(1, (t - sel.t0) / 520); const e = 1 - Math.pow(1 - u, 3);
  const cx = (p.x - cam.x) * cam.z + vw / 2, cy = (p.y - cam.y) * cam.z + vh / 2;
  const nameSize = 22 + 6 * (p.pr >= 3);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.font = `700 ${nameSize}px ${SERIF}`; const nw = ctx.measureText(p.name).width;
  const R0 = Math.max(nw / 2 + 18, 64);
  const sent = p.desc.split(/(?<=\.)\s/).slice(0, 2).join(' ');
  // the clearing
  const R = (R0 + 58) * e;
  const g = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
  g.addColorStop(0, 'rgba(251,247,238,1)'); g.addColorStop(0.82, 'rgba(251,247,238,0.97)'); g.addColorStop(1, 'rgba(251,247,238,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, R * 1.12, R, 0, 0, Math.PI * 2); ctx.fill();
  // the name grows
  ctx.globalAlpha = e; ctx.fillStyle = '#2a2238'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.save(); ctx.translate(cx, cy - 6); ctx.scale(0.6 + 0.4 * e, 0.6 + 0.4 * e); ctx.fillText(p.name, 0, 0); ctx.restore();
  const alt = p.alt ? `${p.altKnown ? '' : '≈ '}${String(p.alt).replace(/(\d)(\d{3})$/, '$1.$2')} m` : '';
  ctx.font = `italic 13px ${SERIF}`; ctx.fillStyle = '#6a5a74'; ctx.fillText(alt, cx, cy + nameSize * 0.75);
  // the description, set as a curving line around it (a spiral, revealed letter by letter)
  ctx.textAlign = 'left'; ctx.font = `italic 12.5px ${SERIF}`; ctx.fillStyle = '#4a3a58';
  const chars = [...sent]; const shown = Math.floor(chars.length * Math.min(1, u * 1.6 + (reduced ? 1 : 0)));
  let a = -Math.PI * 0.95, r = R0;
  for (let i = 0; i < shown; i++) {
    const ch = chars[i]; const w = ctx.measureText(ch).width;
    const x = cx + Math.cos(a) * r * 1.12, y = cy + Math.sin(a) * r;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2); ctx.fillText(ch, 0, 0); ctx.restore();
    const da = (w + 0.4) / r; a += da; r += (15 * da) / (Math.PI * 2);
  }
  ctx.globalAlpha = 1; ctx.setTransform(1, 0, 0, 1, 0, 0);
  return u < 1;
}

// ---------------------------------------------------------------- «Llegeix»: the Segre reads itself, flowing downstream
let reading = false, readLay = null, phase = 0;
const readBtn = document.getElementById('read');
readBtn.addEventListener('click', () => {
  reading = !reading; readBtn.setAttribute('aria-pressed', String(reading));
  if (reading) { prepareReading(); if (cam.z < zBase * 2.2) { const s = meta.rivers[0].pts; const m = s[Math.floor(s.length * 0.45)]; flyTo(m[0], m[1] - 20, zBase * 3); } }
  req();
});
function prepareReading() {
  const fs = fsFor(cam.z) * 1.12; let P = meta.rivers[0].pts; if (P[0][0] > P[P.length - 1][0]) P = [...P].reverse();
  const words = LEX.segre.split(' ').filter(Boolean);
  // world-space layout of the sentence along the river
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  readLay = { P, cum, L: cum[cum.length - 1], words, fs };
}
function drawReading(dt) {
  if (!readLay) return false;
  const { P, cum, L, words } = readLay; const z = cam.z; const fs = fsFor(z) * 1.12;
  if (!reduced) phase += dt * 16 / z * Math.min(2.2, z / zBase); // world units per second
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sx = (x) => (x - cam.x) * z + vw / 2, sy = (y) => (y - cam.y) * z + vh / 2;
  // clear the static ribbon
  ctx.strokeStyle = 'rgba(251,247,238,0.94)'; ctx.lineWidth = fs * 3.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
  ctx.font = `italic 600 ${fs}px ${SERIF}`; ctx.textBaseline = 'middle';
  const sp = ctx.measureText(' ').width / z;
  // total sentence length (world)
  if (!readLay.wl || readLay.fsz !== fs) { readLay.wl = words.map((w) => ctx.measureText(w).width / z); readLay.fsz = fs; readLay.tot = readLay.wl.reduce((a, b) => a + b + sp * 1.2, 0); }
  const tot = readLay.tot;
  let seg = 0;
  const at = (s) => { if (s <= 0) return [P[0][0], P[0][1]]; if (s >= L) return P[P.length - 1]; while (seg < P.length - 2 && cum[seg + 1] < s) seg++; while (seg > 0 && cum[seg] > s) seg--; const f = (s - cum[seg]) / (cum[seg + 1] - cum[seg] || 1); return [P[seg][0] + (P[seg + 1][0] - P[seg][0]) * f, P[seg][1] + (P[seg + 1][1] - P[seg][1]) * f]; };
  const blues = ['#2a5fae', '#2f74c6', '#4a92dc'];
  for (let line = -1; line <= 1; line++) {
    let s = -((phase + line * tot * 0.37) % tot + tot) % tot; seg = 0;
    let k = 0;
    const off = line * fs * 1.04;
    ctx.fillStyle = blues[line + 1];
    while (s < L) {
      const w = readLay.wl[k % words.length];
      if (s + w > 0) {
        const a = at(Math.max(0, s)), b = at(Math.min(L, s + w));
        const ax = sx(a[0]), ay = sy(a[1]), bx = sx(b[0]), by = sy(b[1]);
        if (ax > -80 && ax < vw + 80 && ay > -40 && ay < vh + 40 && s >= 0) {
          let dx = bx - ax, dy = by - ay; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
          ctx.setTransform(DPR * dx, DPR * dy, -DPR * dy, DPR * dx, DPR * (ax - dy * off), DPR * (ay + dx * off));
          ctx.fillText(words[k % words.length], 0, 0);
        }
      }
      s += w + sp * 1.2; k++;
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return !reduced;
}

// ---------------------------------------------------------------- boot
function boot() {
  resize(); frameInitial(); clampCam();
  buildBase();
  detail = null; prevDetail = null;
  frame(performance.now());
}
boot();
document.getElementById('loading').classList.add('off');
requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }));
if (!matchMedia('(pointer: coarse)').matches) hint.textContent = 'fes zoom per llegir';
setTimeout(hideHint, 7000);
let rT = 0;
addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { const keep = { ...cam }; const oldBase = zBase; resize(); frameInitial(); if (Math.abs(oldBase - zBase) / zBase < 0.05) Object.assign(cam, keep); clampCam(); buildBase(); detail = null; req(); scheduleSettle(); }, 200); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) req(); });

// «Píxel»: the Cerdanya as one pixel-art overworld.
// The valley is a pre-painted sheet (see scripts/propostes/pixel/bake.mjs);
// this file only shows it: whole-pixel zoom steps, pan with inertia, drifting
// clouds whose shadows recolour the ground inside the palette, a two-frame
// shimmer, and village signs set in a bitmap font drawn for this map.
import { PALETTE } from './palette.js';
import { drawText, textWidth, textRows } from './font.js';

const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d', { alpha: false });
const HEX = Object.fromEntries(PALETTE.map((c) => [c.key, c.hex]));
const here = new URL('.', import.meta.url);
const loadImage = (name) => new Promise((ok, fail) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => fail(new Error('no es pot carregar ' + name)); im.src = new URL(name, here); });
const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

const [data, artImg, artBImg, skyImg, cloudImg] = await Promise.all([
  fetch(new URL('data.json', here)).then((r) => r.json()),
  loadImage('art.png'), loadImage('artb.png'), loadImage('sky.png'), loadImage('clouds.png'),
]).catch((err) => { document.querySelector('.chrome').insertAdjacentHTML('beforeend', '<span>No s’ha pogut carregar el mapa</span>'); throw err; });
const W = data.w, H = data.h;

// ---- sheets: the two frames, and the same two as seen under a cloud ----
const frames = [newCanvas(W, H), newCanvas(W, H)];
for (const f of frames) f.getContext('2d').drawImage(artImg, 0, 0);
frames[1].getContext('2d').drawImage(artBImg, 0, 0);
const pack = (hex) => (0xff000000 | (parseInt(hex.slice(5, 7), 16) << 16) | (parseInt(hex.slice(3, 5), 16) << 8) | parseInt(hex.slice(1, 3), 16)) >>> 0;
const darkOf = new Map(PALETTE.map((c) => [pack(c.hex), pack(HEX[c.dark])]));
function shadowed(src) { // every colour swapped for its darker neighbour in the palette
  const out = newCanvas(W, H), c = out.getContext('2d');
  c.drawImage(src, 0, 0);
  const id = c.getImageData(0, 0, W, H), px = new Uint32Array(id.data.buffer);
  let last = 0, lastOut = 0;
  for (let i = 0; i < px.length; i++) {
    const v = px[i]; if (v >>> 24 === 0) continue;
    if (v !== last) { last = v; lastOut = darkOf.get(v) ?? v; }
    px[i] = lastOut;
  }
  c.putImageData(id, 0, 0);
  return out;
}
const shadows = frames.map(shadowed);
const scratch = newCanvas(Math.max(...data.clouds.map((c) => c.w)), Math.max(...data.clouds.map((c) => c.sh)));
const sctx = scratch.getContext('2d');

// ---- signs: one little wooden board per place, kept in an atlas ----
const places = data.places;
const atlas = newCanvas(640, 1024), actx = atlas.getContext('2d');
{
  let x = 0, y = 0, rowH = 0;
  for (const pl of places) {
    const town = pl.p >= 4, big = pl.p >= 3;
    const tw = textWidth(pl.n), [r0, r1] = textRows(pl.n);
    const padX = big ? 4 : 3, padY = big ? 3 : 2, w = tw + padX * 2, h = r1 - r0 + 1 + padY * 2;
    if (x + w + 1 > atlas.width) { x = 0; y += rowH + 1; rowH = 0; }
    const fill = town ? HEX.r : big ? HEX.y : HEX.C, low = town ? HEX.R : big ? HEX.o : HEX.y, ink = town ? HEX.C : HEX.m;
    actx.fillStyle = HEX.m; actx.fillRect(x + 1, y, w - 2, h); actx.fillRect(x, y + 1, w, h - 2);
    actx.fillStyle = fill; actx.fillRect(x + 1, y + 1, w - 2, h - 2);
    actx.fillStyle = low; actx.fillRect(x + 1, y + h - 2, w - 2, 1);
    if (town) { actx.fillStyle = HEX.P; actx.fillRect(x + 1, y + 1, w - 2, 1); }
    actx.fillStyle = ink;
    drawText(pl.n, x + padX, y + padY - r0, (px, py) => actx.fillRect(px, py, 1, 1));
    const cx = x + (w >> 1); // the post
    actx.fillStyle = HEX.n; actx.fillRect(cx - 1, y + h, 1, 3); actx.fillStyle = HEX.m; actx.fillRect(cx, y + h, 1, 3);
    pl.sign = { x, y, w, h: h + 3 };
    x += w + 1; rowH = Math.max(rowH, h + 3);
  }
}

// ---- the dialog box shown for the chosen place ----
const dialog = newCanvas(8, 8), dctx = dialog.getContext('2d');
const KIND = { town: 'vila', village: 'poble', hamlet: 'llogaret', neighbourhood: 'veïnat', isolated_dwelling: 'mas' };
function buildDialog(pl) {
  const alt = pl.alt >= 1000 ? `${Math.floor(pl.alt / 1000)}.${String(pl.alt % 1000).padStart(3, '0')}` : String(pl.alt);
  const line2 = `${alt} m`, line3 = pl.m && pl.m !== pl.n ? `${KIND[pl.k] || 'lloc'} de ${pl.m}` : KIND[pl.k] || '';
  const tw = Math.max(textWidth(pl.n), textWidth(line2) + 12, textWidth(line3));
  const w = tw + 14, h = (line3 ? 42 : 31);
  dialog.width = w; dialog.height = h;
  dctx.fillStyle = HEX.m; dctx.fillRect(1, 0, w - 2, h); dctx.fillRect(0, 1, w, h - 2);
  dctx.fillStyle = HEX.C; dctx.fillRect(1, 1, w - 2, h - 2);
  dctx.fillStyle = HEX.k; dctx.fillRect(2, 2, w - 4, 1); dctx.fillRect(2, h - 3, w - 4, 1); dctx.fillRect(2, 2, 1, h - 4); dctx.fillRect(w - 3, 2, 1, h - 4);
  dctx.fillStyle = HEX.y; dctx.fillRect(3, h - 4, w - 6, 1);
  const dot = (x, y) => dctx.fillRect(x, y, 1, 1);
  dctx.fillStyle = HEX.m; drawText(pl.n, 7, 3, dot);
  // a little mountain before the altitude
  dctx.fillStyle = HEX['3']; for (let k = 0; k < 4; k++) dctx.fillRect(7 + 3 - k, 20 + k, 1 + k * 2, 1);
  dctx.fillStyle = HEX.W; dctx.fillRect(10, 20, 1, 1); dctx.fillRect(9, 21, 3, 1);
  dctx.fillStyle = HEX.R; drawText(line2, 18, 14, dot);
  if (line3) { dctx.fillStyle = HEX.n; drawText(line3, 7, 25, dot); }
}

// ---- view ----
// Zoom is counted in whole DEVICE pixels per art pixel (n), so the art is always crisp.
// The canvas is kept coarser than the screen when it can be: one canvas pixel covers
// `grain` device pixels, the smallest grain that divides n and keeps the canvas at or
// under 2 pixels per CSS pixel. (A 3x phone showing 3 device pixels per art pixel
// draws on a canvas of plain CSS size: light, and exact.)
const view = { cx: data.home.x, cy: data.home.y, s: 1 }; // s: canvas pixels per art pixel = n / grain
let dpr = 1, grain = 1, dpe = 1, cw = 1, ch = 1, nMin = 1, nMax = 8, safeBottom = 0;
const labelPool = [];
let selected = null, labels = [], frame = 0, dirty = true, first = true;
const finePointer = window.matchMedia('(pointer: fine)').matches;
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:0;height:env(safe-area-inset-bottom,0px)';
document.body.appendChild(probe);
const clampN = (n) => Math.max(nMin, Math.min(nMax, n));
const bestGrain = (n) => { const lo = Math.ceil(dpr / 2 - 1e-6); for (let g = lo; g <= n; g++) if (n % g === 0) return g; return lo; };
function setGrain(g) {
  const f = dpr / g / dpe; // pointer positions are kept in canvas pixels: carry them over
  for (const p of pts.values()) { p.x *= f; p.y *= f; }
  for (const p of track) { p.x *= f; p.y *= f; }
  midX *= f; midY *= f; downX *= f; downY *= f; if (lastTap) { lastTap.x *= f; lastTap.y *= f; }
  grain = g; dpe = dpr / g;
  const w = Math.max(1, Math.round(window.innerWidth * dpe)), h = Math.max(1, Math.round(window.innerHeight * dpe));
  if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; }
  cw = w; ch = h;
}
function home() {
  const dw = window.innerWidth * dpr, dh = window.innerHeight * dpr;
  // show the whole island when it fits at one CSS pixel per art pixel or more; otherwise open on the plain, nice and chunky
  const fit = Math.floor(Math.min(dw / (W - 40), dh / (H - 30)));
  const n = clampN(fit >= Math.max(1, Math.round(dpr)) ? fit : Math.min(Math.floor(dw / 340), Math.floor(dh / 600)));
  const halfW = dw / n / 2, halfH = dh / n / 2;
  let cx, cy;
  if (halfW * 2 >= W) cx = W / 2;
  else { cx = Math.max(data.home.x, data.banner.x + data.banner.w + 8 - halfW); cx = Math.min(cx, data.home.x + halfW - 70); cx = Math.max(halfW - 20, Math.min(W - halfW + 20, cx)); }
  if (halfH * 2 >= H - 12) cy = H - halfH; // taller than the picture: rest it on the bottom, the spare sky goes above
  else cy = Math.max(halfH, Math.min(H - halfH, data.home.y));
  return { cx, cy, n };
}
function resize() {
  const n0 = Math.round(view.s * grain);
  dpr = window.devicePixelRatio || 1;
  nMin = Math.ceil(dpr / 2 - 1e-6); nMax = Math.max(nMin * 4, Math.round(4 * dpr));
  safeBottom = parseFloat(getComputedStyle(probe).height) || 0;
  motion = null;
  if (first) { const h = home(); setGrain(bestGrain(h.n)); view.cx = h.cx; view.cy = h.cy; view.s = h.n / grain; }
  else { const n = clampN(n0); setGrain(bestGrain(n)); view.s = n / grain; clampView(); }
  dirty = true;
}
// after a zoom ends: land on a whole number of device pixels and give the canvas the grain that suits it
function settle() {
  const n = clampN(Math.round(view.s * grain)), g = bestGrain(n);
  if (g !== grain) setGrain(g);
  view.s = n / grain; clampView(); dirty = true;
}
function clampView() {
  const halfW = cw / view.s / 2, halfH = ch / view.s / 2, slack = 36;
  const lx = Math.min(halfW, W - halfW) - slack, hx = Math.max(halfW, W - halfW) + slack;
  const ly = Math.min(halfH, H - halfH) - slack, hy = Math.max(halfH, H - halfH) + slack;
  view.cx = Math.max(lx, Math.min(hx, view.cx)); view.cy = Math.max(ly, Math.min(hy, view.cy));
}

// ---- clouds ----
const clouds = data.clouds.map((c, k) => ({ ...c, lane: [0.1, 0.52, 0.28, 0.72, 0.4][k % 5], speed: [2.6, 3.4, 2.1, 3.9, 3.0][k % 5], start: [0.15, 0.7, 0.45, 0.02, 0.9][k % 5] }));
const SHADOW_DX = 26, SHADOW_DY = 74;
const drift = { x: 0, y: 0 }; // reused: where a drifting thing is right now
function cloudPos(c, t) {
  const span = W + c.w + 160;
  drift.x = Math.floor(((c.start * span + (t / 1000) * c.speed) % span) - c.w - 80);
  drift.y = Math.round(c.lane * H - c.h / 2) + (c.bob ? Math.round(Math.sin(t / 1900 + c.start * 9) * 1.5) : 0);
  return drift;
}
// hot-air balloons (the valley is known for them) and small flights of birds ride the same wind
const balloons = data.balloons.map((b, k) => ({ ...b, sy: data.balloonShadow.y, sw: data.balloonShadow.w, sh: data.balloonShadow.h, lane: [0.5, 0.63][k % 2], speed: [1.3, 0.9][k % 2], start: [0.62, 0.3][k % 2], bob: true }));
const flights = [{ lane: 0.36, speed: 9, start: 0.2 }, { lane: 0.74, speed: 7, start: 0.75 }].map((f) => ({ ...f, w: data.birds[0].w, h: data.birds[0].h }));

// ---- drawing ----
function layoutLabels(ox, oy, s) {
  // sign pixels: the same size as the art's pixels, but never under one CSS pixel on a phone (two on a desktop) nor over two
  const n = Math.round(s * grain), k = Math.max(1, Math.round(Math.max(dpr * (finePointer ? 2 : 1), Math.min(n, 2 * dpr)) / grain));
  const minP = (s * grain) / dpr >= 1.9 ? 1 : 2;
  const out = labels; out.length = 0;
  for (const pl of places) { // already sorted by importance
    if (pl.p < minP && pl !== selected) continue;
    const w = pl.sign.w * k, h = pl.sign.h * k;
    const ax = ox + (pl.x + 0.5) * s, top = oy + (pl.top - 1) * s;
    if (ax < -w || ax > cw + w || top < -h || top > ch + h * 2) continue;
    const x = Math.round(ax - w / 2), y = Math.round(top - h);
    let free = true;
    if (pl !== selected) for (let j = 0; j < out.length; j++) { const o = out[j]; if (x < o.x + o.w + k && x + w + k > o.x && y < o.y + o.h + k && y + h + k > o.y) { free = false; break; } }
    if (!free) continue;
    const l = labelPool[out.length] || (labelPool[out.length] = {}); // boxes are reused from frame to frame
    l.pl = pl; l.x = x; l.y = y; l.w = w; l.h = h; l.k = k; out.push(l);
  }
}
let frozen = null; // tests can stop the weather at a given moment
function draw(t) {
  if (frozen !== null) t = frozen;
  const s = view.s;
  const ox = Math.round(cw / 2 - view.cx * s), oy = Math.round(ch / 2 - view.cy * s);
  ctx.imageSmoothingEnabled = false;
  // sky above, sea of clouds below, the strip in between
  const y0 = Math.max(0, oy), y1 = Math.min(ch, oy + Math.round(H * s));
  if (y0 > 0) { ctx.fillStyle = data.skyTop; ctx.fillRect(0, 0, cw, y0); }
  if (y1 < ch) { ctx.fillStyle = data.skyBottom; ctx.fillRect(0, Math.max(0, y1), cw, ch - Math.max(0, y1)); }
  if (y1 > y0) {
    const sy = (y0 - oy) / s, sh = (y1 - y0) / s, tile = data.skyW * s;
    for (let x = ox - Math.ceil(ox / tile) * tile; x < cw; x += tile) ctx.drawImage(skyImg, 0, sy, data.skyW, sh, Math.round(x), y0, Math.ceil(tile), y1 - y0);
  }
  // the valley: only what is on screen
  const ax0 = Math.max(0, Math.floor(-ox / s)), ay0 = Math.max(0, Math.floor(-oy / s));
  const ax1 = Math.min(W, Math.ceil((cw - ox) / s)), ay1 = Math.min(H, Math.ceil((ch - oy) / s));
  if (ax1 > ax0 && ay1 > ay0) ctx.drawImage(frames[frame], ax0, ay0, ax1 - ax0, ay1 - ay0, ox + Math.round(ax0 * s), oy + Math.round(ay0 * s), Math.round((ax1 - ax0) * s), Math.round((ay1 - ay0) * s));
  // cloud shadows: the darker sheet seen through the shadow's shape
  for (const c of clouds) {
    const p = cloudPos(c, t), x = p.x + SHADOW_DX, y = p.y + SHADOW_DY;
    if (x + c.w < ax0 || x > ax1 || y + c.sh < ay0 || y > ay1) continue;
    sctx.globalCompositeOperation = 'copy'; sctx.drawImage(cloudImg, 0, c.sy, c.w, c.sh, 0, 0, c.w, c.sh);
    sctx.globalCompositeOperation = 'source-in'; sctx.drawImage(shadows[frame], x, y, c.w, c.sh, 0, 0, c.w, c.sh);
    ctx.drawImage(scratch, 0, 0, c.w, c.sh, ox + Math.round(x * s), oy + Math.round(y * s), Math.round(c.w * s), Math.round(c.sh * s));
  }
  // balloons with their small shadows, birds
  for (const b of balloons) {
    const p = cloudPos(b, t), x = p.x + 2, y = Math.round(b.lane * H) + 30;
    if (p.x + b.w < ax0 - 30 || p.x > ax1 + 30) continue;
    sctx.globalCompositeOperation = 'copy'; sctx.drawImage(cloudImg, 0, b.sy, b.sw, b.sh, 0, 0, b.sw, b.sh);
    sctx.globalCompositeOperation = 'source-in'; sctx.drawImage(shadows[frame], x, y, b.sw, b.sh, 0, 0, b.sw, b.sh);
    ctx.drawImage(scratch, 0, 0, b.sw, b.sh, ox + Math.round(x * s), oy + Math.round(y * s), Math.round(b.sw * s), Math.round(b.sh * s));
    ctx.drawImage(cloudImg, 0, b.y, b.w, b.h, ox + Math.round(p.x * s), oy + Math.round(p.y * s), Math.round(b.w * s), Math.round(b.h * s));
  }
  const flap = data.birds[Math.floor(t / 260) & 1];
  for (const f of flights) { const p = cloudPos(f, t); ctx.drawImage(cloudImg, 0, flap.y, flap.w, flap.h, ox + Math.round(p.x * s), oy + Math.round(p.y * s), Math.round(flap.w * s), Math.round(flap.h * s)); }
  // the clouds themselves
  for (const c of clouds) {
    const p = cloudPos(c, t);
    if (p.x + c.w < ax0 - 4 || p.x > ax1 + 4 + cw / s || p.y + c.h < (0 - oy) / s || p.y > (ch - oy) / s) continue;
    ctx.drawImage(cloudImg, 0, c.y, c.w, c.h, ox + Math.round(p.x * s), oy + Math.round(p.y * s), Math.round(c.w * s), Math.round(c.h * s));
  }
  // signs
  layoutLabels(ox, oy, s);
  for (let i = labels.length - 1; i >= 0; i--) { const l = labels[i], g = l.pl.sign; ctx.drawImage(atlas, g.x, g.y, g.w, g.h, l.x, l.y, l.w, l.h); }
  if (selected) {
    const l = labels.find((o) => o.pl === selected);
    if (l) { // the chosen sign comes to the front, framed, with a bobbing arrow over it
      const k = l.k, g = selected.sign, bh = (g.h - 3) * k;
      ctx.fillStyle = HEX.r; ctx.fillRect(l.x - k, l.y - k, l.w + 2 * k, bh + 2 * k);
      ctx.drawImage(atlas, g.x, g.y, g.w, g.h, l.x, l.y, l.w, l.h);
      const ax = l.x + (l.w >> 1), ay = l.y - (7 + (Math.floor(t / 400) & 1)) * k;
      ctx.fillStyle = HEX.m; for (let r = 0; r < 5; r++) ctx.fillRect(ax - (5 - r) * k, ay + r * k, (11 - r * 2) * k, k);
      ctx.fillStyle = HEX.y; for (let r = 0; r < 3; r++) ctx.fillRect(ax - (3 - r) * k, ay + (r + 1) * k, (7 - r * 2) * k, k);
    }
  }
  // dialog
  if (selected) {
    let k = Math.max(1, Math.round(2 * dpe)); while (k > 1 && dialog.width * k > cw - 16 * dpe) k--;
    const w = dialog.width * k, h = dialog.height * k;
    ctx.drawImage(dialog, Math.round((cw - w) / 2), Math.round(ch - h - (safeBottom + 18) * dpe), w, h);
  }
  if (first) { first = false; document.documentElement.dataset.ready = 'true'; }
}

// ---- motion: inertia after a drag, and eased snaps to whole-pixel zooms ----
let motion = null; // { type: 'glide', vx, vy } | { type: 'zoom', from, to, n, ax, ay, px, py, t0, dur } | { type: 'fly', from, to, t0, dur }
let lastT = 0, raf = 0;
const pts = new Map(); // pointers that are down, in canvas pixels
let track = [], moved = false, downAt = 0, downX = 0, downY = 0, lastTap = null, pinched = false, midX = 0, midY = 0;
function loop(t) {
  raf = 0;
  const dt = Math.min(50, t - lastT || 16); lastT = t;
  if (motion) {
    if (motion.type === 'glide') {
      view.cx -= motion.vx * dt; view.cy -= motion.vy * dt;
      const f = Math.exp(-dt / 300); motion.vx *= f; motion.vy *= f;
      const bx = view.cx, by = view.cy; clampView();
      if (Math.hypot(motion.vx, motion.vy) * view.s < 0.02 || (bx !== view.cx && by !== view.cy)) motion = null;
    } else {
      const u = Math.min(1, (t - motion.t0) / motion.dur), e = 1 - (1 - u) ** 3;
      if (motion.type === 'zoom') { view.s = motion.from * (motion.to / motion.from) ** e; view.cx = motion.ax - (motion.px - cw / 2) / view.s; view.cy = motion.ay - (motion.py - ch / 2) / view.s; }
      else { view.s = motion.from.s * (motion.to.s / motion.from.s) ** e; view.cx = motion.from.cx + (motion.to.cx - motion.from.cx) * e; view.cy = motion.from.cy + (motion.to.cy - motion.from.cy) * e; }
      clampView();
      if (u >= 1) { view.s = motion.type === 'zoom' ? motion.to : motion.to.s; motion = null; settle(); }
    }
    dirty = true;
  }
  if (dirty) { dirty = false; draw(t); }
  if (motion) schedule();
}
function schedule() { if (!raf && !document.hidden) raf = requestAnimationFrame(loop); }
const invalidate = () => { dirty = true; schedule(); };
const zoomN = () => view.s * grain; // device pixels per art pixel right now
function zoomTo(n, px = cw / 2, py = ch / 2, dur = 190) { // glide to n device pixels per art pixel, keeping the art under (px, py) in place
  n = clampN(Math.round(n));
  const ax = view.cx + (px - cw / 2) / view.s, ay = view.cy + (py - ch / 2) / view.s;
  motion = { type: 'zoom', from: view.s, to: n / grain, n, ax, ay, px, py, t0: performance.now(), dur }; lastT = performance.now(); schedule();
}
function snap(px = cw / 2, py = ch / 2) { const n = clampN(Math.round(zoomN())); if (Math.abs(n - zoomN()) > 1e-3) zoomTo(n, px, py, 140); else { settle(); schedule(); } }
function zoomAbout(px, py, s1) {
  const ax = view.cx + (px - cw / 2) / view.s, ay = view.cy + (py - ch / 2) / view.s;
  view.s = s1; view.cx = ax - (px - cw / 2) / s1; view.cy = ay - (py - ch / 2) / s1; clampView(); invalidate();
}
const pinchClamp = (s) => Math.max((nMin * 0.7) / grain, Math.min((nMax * 1.3) / grain, s));

// ---- the slow tick: water shimmer and cloud drift ----
let ticker = 0;
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function tick() { frame = Math.floor(performance.now() / 650) & 1; invalidate(); }
function startTicker() { if (!ticker && !still) ticker = setInterval(tick, 180); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearInterval(ticker); ticker = 0; if (raf) { cancelAnimationFrame(raf); raf = 0; } } else { startTicker(); invalidate(); } });

// ---- choosing a place ----
function select(pl) { selected = pl; if (pl) buildDialog(pl); invalidate(); }
function pick(px, py) {
  const pad = 5 * dpe;
  for (const l of labels) if (px >= l.x - pad && px <= l.x + l.w + pad && py >= l.y - pad && py <= l.y + l.h + pad) return l.pl;
  const ax = view.cx + (px - cw / 2) / view.s, ay = view.cy + (py - ch / 2) / view.s, reach = Math.max(9, (16 * dpe) / view.s);
  let best = null, bd = reach;
  for (const pl of places) { const d = Math.hypot(pl.x - ax, pl.y - 3 - ay); if (d < bd) { bd = d; best = pl; } }
  return best;
}

// ---- input ----
const pos = (e) => ({ x: e.clientX * dpe, y: e.clientY * dpe });
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  const p = pos(e); pts.set(e.pointerId, p); motion = null;
  if (pts.size === 1) { moved = false; pinched = false; downAt = performance.now(); downX = p.x; downY = p.y; track = [{ x: p.x, y: p.y, t: downAt }]; canvas.classList.add('dragging'); }
  else pinched = true;
});
canvas.addEventListener('pointermove', (e) => {
  const prev = pts.get(e.pointerId);
  if (!prev) { if (e.pointerType === 'mouse') { const p = pos(e); canvas.style.cursor = labels.some((l) => p.x >= l.x && p.x <= l.x + l.w && p.y >= l.y && p.y <= l.y + l.h) ? 'pointer' : ''; } return; }
  const p = pos(e);
  if (pts.size === 1) {
    if (!moved && Math.hypot(p.x - downX, p.y - downY) > 6 * dpe) moved = true;
    if (moved && !(motion && motion.type === 'zoom')) { view.cx -= (p.x - prev.x) / view.s; view.cy -= (p.y - prev.y) / view.s; clampView(); invalidate(); }
    const now = performance.now(); track.push({ x: p.x, y: p.y, t: now }); while (track.length > 2 && now - track[0].t > 90) track.shift();
  } else if (pts.size === 2) {
    let other = null; for (const [id, q] of pts) if (id !== e.pointerId) other = q;
    const d0 = Math.hypot(prev.x - other.x, prev.y - other.y) || 1, d1 = Math.hypot(p.x - other.x, p.y - other.y) || 1;
    const m0x = (prev.x + other.x) / 2, m0y = (prev.y + other.y) / 2; midX = (p.x + other.x) / 2; midY = (p.y + other.y) / 2;
    view.cx -= (midX - m0x) / view.s; view.cy -= (midY - m0y) / view.s;
    zoomAbout(midX, midY, pinchClamp((view.s * d1) / d0));
  }
  prev.x = p.x; prev.y = p.y;
});
function release(e) {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  if (pts.size === 1) { snap(midX, midY); return; } // one finger left after a pinch: settle the zoom
  if (pts.size > 0) return;
  canvas.classList.remove('dragging');
  const now = performance.now(), p = pos(e);
  if (pinched) { if (!motion) snap(midX, midY); return; }
  if (Math.abs(zoomN() - Math.round(zoomN())) > 1e-3) { snap(p.x, p.y); return; } // a drag that interrupted a zoom
  if (!moved && now - downAt < 400 && e.type === 'pointerup') { tap(p.x, p.y, now); return; }
  const a = track[0], b = track[track.length - 1];
  if (b && a && b.t - a.t > 8 && now - b.t < 60) { const vx = (b.x - a.x) / (b.t - a.t) / view.s, vy = (b.y - a.y) / (b.t - a.t) / view.s; if (Math.hypot(vx, vy) * view.s > 0.15 * dpe) { motion = { type: 'glide', vx, vy }; lastT = now; schedule(); } }
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
function goHome(dur = 420) { const h = home(); motion = { type: 'fly', from: { ...view }, to: { cx: h.cx, cy: h.cy, s: h.n / grain }, t0: performance.now(), dur }; lastT = performance.now(); schedule(); }
function tap(px, py, now) {
  if (lastTap && now - lastTap.t < 320 && Math.hypot(px - lastTap.x, py - lastTap.y) < 30 * dpe) { // double tap: twice as close, or back home from the closest
    lastTap = null;
    const n = Math.round(zoomN());
    if (n >= nMax) goHome(); else zoomTo(n * 2, px, py, 240);
    return;
  }
  lastTap = { x: px, y: py, t: now };
  select(pick(px, py));
}
let wheelAcc = 0, wheelAt = 0, wheelSnap = 0;
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = pos(e), dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
  if (e.ctrlKey) { // trackpad pinch
    motion = null; zoomAbout(p.x, p.y, pinchClamp(view.s * Math.exp(-dy * 0.012)));
    clearTimeout(wheelSnap); wheelSnap = setTimeout(() => snap(e.clientX * dpe, e.clientY * dpe), 160);
    return;
  }
  wheelAcc += dy; const now = performance.now();
  if (Math.abs(wheelAcc) >= 40 && now - wheelAt > 110) {
    const base = motion && motion.type === 'zoom' ? motion.n : Math.round(zoomN());
    zoomTo(base + (wheelAcc < 0 ? 1 : -1), p.x, p.y); wheelAcc = 0; wheelAt = now;
  }
}, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  const step = (48 * dpe) / view.s;
  if (e.key === 'ArrowLeft') view.cx -= step; else if (e.key === 'ArrowRight') view.cx += step; else if (e.key === 'ArrowUp') view.cy -= step; else if (e.key === 'ArrowDown') view.cy += step;
  else if (e.key === '+' || e.key === '=') return zoomTo(Math.round(zoomN()) + 1);
  else if (e.key === '-') return zoomTo(Math.round(zoomN()) - 1);
  else if (e.key === '0') return goHome();
  else if (e.key === 'Escape') return select(null);
  else return;
  clampView(); invalidate();
});

window.addEventListener('resize', () => { resize(); schedule(); });
resize();
startTicker(); // (stays off when the visitor asked for reduced motion: the weather stands still)
schedule();
// a small handle for tests and screenshots
window.__pixel = { view, zoomTo, state: () => ({ n: zoomN(), grain, canvas: [cw, ch], cx: view.cx, cy: view.cy }), freeze: (ms) => { frozen = ms; invalidate(); }, select: (name) => select(places.find((p) => p.n === name) || null) };

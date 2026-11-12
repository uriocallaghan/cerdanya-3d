// Panorama — a painted 360° view from the ground.
//
// The page never draws a map. For each viewpoint the bake (scripts/propostes/
// panorama) cast rays against the elevation model; here a worker turns that
// into gouache tiles, grouped in three depth strips, and every frame the canvas
// just blits: sky, cloud sprites, far / middle / near strips, the meadow.
import { TILE, P0, makeView, paintTile } from './paint.js';
import { makeSky, makeSun, makeClouds, SKY_LO, SKY_HI, SKY_TOP, SKY_BOTTOM } from './sky.js';
import { makeMeadow } from './meadow.js';
import { villageSprite } from './village.js';

const $ = (s) => document.querySelector(s);
const cv = $('#c'), ctx = cv.getContext('2d', { alpha: false });
const veil = $('#veil'), caption = $('#caption'), card = $('#card'), menu = $('#menu'), postBtn = $('#post'), gyroBtn = $('#gyro');
const qs = new URLSearchParams(location.search);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const mod = (a, n) => ((a % n) + n) % n;
const fmtM = (m) => String(Math.round(m)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' m';
const fmtKm = (k) => (k < 10 ? k.toFixed(1).replace('.', ',') : String(Math.round(k))) + ' km';

// ---- screen ------------------------------------------------------------------
let DPR = 1, W = 0, H = 0, portrait = true, V = 2, HF = 0.56, fov0 = 48, fov = 48, az = 0, pitch = 0;
let insetTop = 0;
function measure() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * DPR), h = Math.round(innerHeight * DPR);
  const was = V;
  portrait = h > w * 1.1;
  V = portrait ? 2 : 1.6;
  HF = portrait ? 0.56 : 0.5;
  const f0 = portrait ? 48 : clamp(48 * (w / h) * 1.06, 56, 96);
  if (f0 !== fov0) { fov = clamp((fov / fov0) * f0, 10, portrait ? 80 : 125); fov0 = f0; }
  if (w !== W || h !== H) { W = cv.width = w; H = cv.height = h; }
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);visibility:hidden';
  document.body.appendChild(probe); insetTop = probe.offsetHeight; probe.remove();
  return was !== V;
}

// ---- sky and meadow (built once) ------------------------------------------------
let skyTex, sunTex, clouds, meadow, meta, view = null, props = null, labels = [];
let cloudOff = 0, villages = [];

// ---- landscape tiles ----------------------------------------------------------
const tiles = new Map();
let worker = null, inflight = 0, viewSerial = 0, tileBytes = 0, frameNo = 0, dirty = true;
const queue = [];
const MAX_BYTES = (coarse ? 90 : 160) * 1048576;
let localView = null; // main-thread fallback painter
function startWorker() {
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const m = e.data; if (m.type === 'tile') onTile(m); else if (m.type === 'view') pump(); };
    worker.onerror = () => { worker = null; inflight = 0; if (view) { localView = makeView(meta, view, view._gb, view._rg); pump(); } };
  } catch { worker = null; }
}
function onTile(m) {
  inflight = Math.max(0, inflight - 1);
  if (m.id !== view?.id) { pump(); return; }
  const t = tiles.get(m.key);
  if (t && !t.ready) {
    for (const p of m.parts) {
      const c = document.createElement('canvas');
      c.width = TILE; c.height = p.h;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.data), TILE, p.h), 0, 0);
      t.parts[p.g] = c; t.y0[p.g] = p.y0; t.h[p.g] = p.h; t.bytes += TILE * p.h * 4;
    }
    t.ready = true; tileBytes += t.bytes; dirty = true;
    evict();
  }
  pump();
}
function evict() {
  if (tileBytes <= MAX_BYTES) return;
  const old = [...tiles.values()].filter((t) => t.ready && t.lod > 0 && t.used < frameNo - 2).sort((a, b) => a.used - b.used);
  for (const t of old) {
    if (tileBytes <= MAX_BYTES * 0.8) break;
    for (const c of t.parts) if (c) c.width = c.height = 0;
    tileBytes -= t.bytes; tiles.delete(t.key);
  }
}
function want(lod, tx, prio) {
  const key = lod + ':' + tx;
  let t = tiles.get(key);
  if (!t) { t = { key, lod, tx, parts: [null, null, null], y0: [0, 0, 0], h: [0, 0, 0], ready: false, posted: false, used: frameNo, bytes: 0, prio }; tiles.set(key, t); queue.push(t); }
  else if (!t.posted) t.prio = Math.min(t.prio, prio);
  return t;
}
function pump() {
  if (!view) return;
  if (!worker && !localView) return;
  while (inflight < 2 && queue.length) {
    let bi = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].prio < queue[bi].prio) bi = i;
    const t = queue.splice(bi, 1)[0];
    if (!tiles.has(t.key)) continue;
    // drop stale requests for detail nobody is looking at any more
    if (t.lod > 0 && t.used < frameNo - 30) { tiles.delete(t.key); continue; }
    t.posted = true; inflight++;
    if (worker) worker.postMessage({ type: 'tile', id: view.id, key: t.key, lod: t.lod, tx: t.tx, V });
    else setTimeout(() => { const r = paintTile(localView, t.lod, t.tx, V); onTile({ id: view.id, key: t.key, parts: r.parts.map((p) => ({ g: p.g, y0: p.y0, h: p.h, data: p.data.buffer })) }); }, 0);
  }
}
function flushTiles() {
  for (const t of tiles.values()) for (const c of t.parts) if (c) c.width = c.height = 0;
  tiles.clear(); queue.length = 0; tileBytes = 0;
}

// ---- data ---------------------------------------------------------------------
async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  let bmp;
  try { bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch { bmp = await createImageBitmap(blob); }
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  c.width = c.height = 0;
  return d;
}
const KIND = { town: 'vila', village: 'poble', hamlet: 'llogaret', neighbourhood: 'veïnat', isolated_dwelling: 'masia' };
const FONT = (px, w = 600, it = true) => `${it ? 'italic ' : ''}${w} ${px * DPR}px "Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua","URW Palladio L",P052,Georgia,serif`;
function buildLabels(v) {
  const out = [];
  for (const p of v.peaks) {
    const named = !!p.n;
    if (!named && !p.sky && p.km < 3) continue;
    out.push({ type: 'peak', name: p.n, sub: fmtM(p.alt), alt: p.alt, az: p.az, el: p.el, km: p.km, vis: 1, size: named ? 13.5 : 0, subSize: named ? 10.5 : 11.5,
      rank: named ? 0 : p.sky ? 30 - p.alt / 1000 : 60 - p.alt / 1000, minZ: named ? 0 : p.sky ? 0.9 : 2.2, k: -1, w: 0, hgt: 0 });
  }
  for (const p of v.places) {
    const hidden = !p.vis;
    if (hidden && p.p < 2) continue;
    const big = p.p >= 3;
    out.push({ type: 'place', name: p.n, sub: null, alt: p.alt, kind: p.k, az: p.az, el: hidden ? p.occ : p.el, km: p.km, vis: p.vis, size: p.p === 4 ? 16 : big ? 14.5 : p.p === 2 ? 13 : 12,
      rank: (hidden ? 45 : p.p === 4 ? 1 : big ? 5 : p.p === 2 ? 20 : 50) + Math.min(9, p.km / 4), minZ: hidden ? 1.25 : p.p >= 2 ? 0 : 1.7, k: -1, w: 0, hgt: 0 });
  }
  out.sort((a, b) => a.rank - b.rank);
  for (const L of out) {
    let w = 0, h = 0;
    if (L.name) { ctx.font = FONT(L.size, L.type === 'place' && L.size >= 14.5 ? 700 : 600); w = ctx.measureText(L.name).width; h += L.size * DPR * 1.12; }
    if (L.sub) { ctx.font = FONT(L.subSize, 600, false); w = Math.max(w, ctx.measureText(L.sub).width); h += L.subSize * DPR * 1.12; }
    L.w = w + 6 * DPR; L.hgt = h;
  }
  return out;
}

const FLORA = {
  low: { poppy: 0.3, daisy: 0.34, buttercup: 0.2, gentian: 0.04, pink: 0.12 },
  high: { poppy: 0.06, daisy: 0.26, buttercup: 0.2, gentian: 0.3, pink: 0.18 },
};
async function loadView(id, first) {
  const v = meta.views.find((x) => x.id === id) || meta.views[0];
  const serial = ++viewSerial;
  veil.classList.remove('off');
  card.hidden = true; selected = null;
  const [gb, rg] = await Promise.all([pixels(`pano/${v.id}.webp`), pixels(`pano/${v.id}r.webp`), first ? 0 : new Promise((r) => setTimeout(r, 420))]);
  if (serial !== viewSerial) return;
  flushTiles();
  view = v; v._gb = gb; v._rg = rg;
  if (worker) worker.postMessage({ type: 'view', meta: { cols: meta.cols, gcols: meta.gcols, rowDeg: meta.rowDeg, d0: meta.d0, dmax: meta.dmax }, v: { id: v.id, rows: v.rows, top: v.top, bottom: v.bottom, aOff: v.aOff, thr: v.thr }, gb: gb.buffer.slice(0), rg: rg.buffer.slice(0) });
  else localView = makeView(meta, v, gb, rg);
  const idx = meta.views.indexOf(v);
  meadow = makeMeadow(11 + idx * 5, V, v.alt > 1750 ? FLORA.high : FLORA.low, { kind: v.herd || 'sheep', az: v.look - (idx % 2 ? -7 : 7), n: 3 + (idx % 3) }, v.rim);
  // the same few props, arranged differently at each viewpoint
  const fl = idx % 2 ? -1 : 1, fw = fov0 / 48;
  props = { firs: [v.look - fl * 22.5 * fw, v.look + fl * 141], fence: v.look + fl * (idx % 3 ? 7 : -3) * fw, sign: v.look + fl * 18.5 * fw };
  labels = buildLabels(v);
  {
    const near = (m) => v.thr.reduce((b, t) => (Math.abs(Math.log(t / m)) < Math.abs(Math.log(b / m)) ? t : b), v.thr[0]);
    const t1 = near(2300), t2 = Math.max(near(9000), t1 + 1);
    villages = v.places.filter((p) => p.vis).map((p) => {
      const size = p.k === 'town' ? 4 : p.p >= 3 ? 3 : p.k === 'village' ? 2 : p.k === 'isolated_dwelling' ? 0 : 1;
      const metres = [90, 170, 330, 520, 850][size], m = p.km * 1000;
      return { p, size, cv: null, wd: Math.min([4, 6, 9, 12, 17][size], ((metres / m) * 180) / Math.PI * 1.5), g: m <= t1 ? 0 : m <= t2 ? 1 : 2, a: 1 - 0.5 * (1 - Math.exp(-Math.pow(p.km / 23, 1.35))) };
    }).sort((a, b) => b.p.km - a.p.km);
  }
  cloudOff = v.look + (idx % 2 ? -8 : 9) - clouds[1].list[idx % clouds[1].list.length].az;
  if (first) { az = +qs.get('az') || v.look; fov = +qs.get('fov') || fov0; pitch = +qs.get('pitch') || 0; }
  else { az = v.look; fov = fov0; pitch = 0; }
  velAz = velPitch = 0;
  for (let tx = 0; tx < 8; tx++) want(0, tx, tx);
  waiting = true;
  pump();
  for (const b of menu.querySelectorAll('li button')) b.setAttribute('aria-current', String(b.dataset.id === v.id));
  history.replaceState(null, '', v === meta.views[0] ? location.pathname : `?v=${v.id}`);
}
let waiting = true;
function arrived() {
  waiting = false;
  veil.classList.add('off');
  caption.innerHTML = '';
  const b = document.createElement('span'); b.textContent = view.name;
  const s = document.createElement('small'); s.textContent = `${view.sub} · ${fmtM(view.alt)}`;
  caption.append(b, s);
  caption.classList.add('on');
  clearTimeout(arrived.t);
  arrived.t = setTimeout(() => caption.classList.remove('on'), 3600);
  document.documentElement.dataset.ready = 'true';
}

// ---- drawing -----------------------------------------------------------------
let hx = 0, velAz = 0, velPitch = 0, curLod = 1, selected = null;
const placed = [];
const cam = { W: 0, H: 0, az: 0, ppd: 1, V: 2, y0: 0, hx: 0, bottomEl: -24, sizeK: 1 };
const GPAR = [0.34, 0.14, 0]; // sway of the near / middle / far strips

function drawLand(g, ppd, pv, y0, lod) {
  const n = 8 << lod, P = P0 * (1 << lod), s = ppd / P, tdeg = TILE / P, half = W / ppd / 2, ox = hx * GPAR[g];
  const yTop = y0 - view.top * pv;
  const first = Math.floor((az - half - 1) / tdeg), last = Math.floor((az + half + 1) / tdeg);
  for (let k = first; k <= last; k++) {
    const tx = mod(k, n), xa = Math.round(W / 2 + (k * tdeg - az) * ppd + ox), xb = Math.round(W / 2 + ((k + 1) * tdeg - az) * ppd + ox);
    const t = tiles.get(lod + ':' + tx);
    if (t && t.ready) {
      t.used = frameNo;
      const c = t.parts[g];
      if (c) ctx.drawImage(c, 0, 0, TILE, t.h[g], xa, yTop + t.y0[g] * s, xb - xa, t.h[g] * s);
      continue;
    }
    for (let l = lod - 1; l >= 0; l--) {
      const sh = lod - l, t2 = tiles.get(l + ':' + (tx >> sh));
      if (!t2 || !t2.ready) continue;
      t2.used = frameNo;
      const c = t2.parts[g];
      if (c) { const sub = TILE >> sh, s2 = ppd / (P0 * (1 << l)); ctx.drawImage(c, (tx & ((1 << sh) - 1)) * sub, 0, sub, t2.h[g], xa, yTop + t2.y0[g] * s2, xb - xa, t2.h[g] * s2); }
      break;
    }
  }
}
function wantVisible(ppd, lod) {
  const n = 8 << lod, tdeg = TILE / (P0 * (1 << lod)), half = W / ppd / 2;
  const first = Math.floor((az - half - 1) / tdeg) - 1, last = Math.floor((az + half + 1) / tdeg) + 1, mid = az / tdeg;
  let all = true;
  for (let k = first; k <= last; k++) {
    const edge = k === first || k === last, t = want(lod, mod(k, n), Math.abs(k + 0.5 - mid) + (edge ? 4 : 0));
    t.used = frameNo;
    if (!t.ready && !edge) all = false;
  }
  return all;
}

function drawClouds(ppd, pv, y0, t) {
  const half = W / ppd / 2;
  for (const L of clouds) {
    for (const c of L.list) {
      const a = c.az + cloudOff + (reduce ? 0 : L.drift * t), dx = wrap180(a - az), w = c.wd * ppd;
      if (Math.abs(dx) - c.wd / 2 > half + 1) continue;
      const h = (w * c.cv.height) / c.cv.width, base = y0 - c.base * pv, yb = base + h * 0.14;
      if (yb < 0 || yb - h > H) continue;
      ctx.drawImage(c.cv, W / 2 + dx * ppd - w / 2 + hx * L.par, yb - h, w, h);
    }
  }
}

function drawVillages(ppd, pv, y0) {
  const half = W / ppd / 2, minW = 15 * DPR;
  for (const o of villages) {
    const dx = wrap180(o.p.az - az);
    if (Math.abs(dx) > half + 14 || o.p.el < meadow.rim(o.p.az) + 0.2) continue;
    if (!o.cv) o.cv = villageSprite(o.p.n, o.size);
    const w = Math.max(minW * (0.7 + o.size * 0.2), o.wd * ppd), h = (w * o.cv.height) / o.cv.width;
    const x = W / 2 + dx * ppd + hx * GPAR[o.g], y = y0 - o.p.el * pv;
    if (y < -h || y - h > H) continue;
    ctx.globalAlpha = o.a;
    ctx.drawImage(o.cv, x - w / 2, y - h * 0.74, w, h);
  }
  ctx.globalAlpha = 1;
}

function layoutLabels(ppd, pv, y0) {
  placed.length = 0;
  const z = fov0 / fov, topLimit = (insetTop + 84) * DPR, pad = 3 * DPR;
  const step = 15 * DPR;
  let peaksShown = 0;
  for (const L of labels) {
    if (L.minZ > z) { L.k = -1; continue; }
    const x = W / 2 + wrap180(L.az - az) * ppd, y = y0 - L.el * pv;
    if (x < -20 || x > W + 20 || y < topLimit + 20 || y > H - 30 * DPR || L.el < meadow.rim(L.az) + 0.3) { L.k = -1; continue; }
    if (L.type === 'peak' && !L.name) { if (peaksShown >= 1 + z * 2.4) { L.k = -1; continue; } }
    const lx = clamp(x - L.w / 2, 4 * DPR, W - L.w - 4 * DPR);
    if (Math.abs(lx + L.w / 2 - x) > L.w * 0.45) { L.k = -1; continue; }
    const base = y - (L.type === 'peak' ? 13 : 11) * DPR;
    let done = false;
    for (let i = -1; i < 6 && !done; i++) {
      const k = i < 0 ? L.k : i;
      if (k < 0 || (i >= 0 && k === L.k)) continue;
      const ly = base - k * step - L.hgt;
      if (ly < topLimit) continue;
      let hit = false;
      for (const q of placed) {
        if (lx < q.x + q.w + pad && lx + L.w + pad > q.x && ly < q.y + q.h + pad && ly + L.hgt + pad > q.y) { hit = true; break; }
        // do not run a leader through another label
        if (x > q.x - pad && x < q.x + q.w + pad && ly + L.hgt < q.y + q.h && y > q.y) { hit = true; break; }
        if (q.fx > lx - pad && q.fx < lx + L.w + pad && q.y + q.h < ly + L.hgt && q.fy > ly) { hit = true; break; }
      }
      if (hit) continue;
      L.k = k;
      placed.push({ L, x: lx, y: ly, w: L.w, h: L.hgt, fx: x, fy: y });
      if (L.type === 'peak' && !L.name) peaksShown++;
      done = true;
    }
    if (!done) L.k = -1;
  }
}
const INK = '#2a3154';
function drawLabels() {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.textBaseline = 'top'; ctx.textAlign = 'center';
  // leaders first
  for (const q of placed) {
    const L = q.L, sel = L === selected;
    ctx.strokeStyle = 'rgba(255,250,232,0.75)'; ctx.lineWidth = 2.6 * DPR;
    ctx.beginPath(); ctx.moveTo(q.fx, q.fy - 2 * DPR); ctx.lineTo(q.fx, q.y + q.h + DPR); ctx.stroke();
    ctx.strokeStyle = sel ? '#c2452d' : L.vis ? 'rgba(42,49,84,0.8)' : 'rgba(42,49,84,0.5)'; ctx.lineWidth = (sel ? 1.6 : 1) * DPR;
    if (!L.vis) ctx.setLineDash([3 * DPR, 3 * DPR]);
    ctx.beginPath(); ctx.moveTo(q.fx, q.fy - 2 * DPR); ctx.lineTo(q.fx, q.y + q.h + DPR); ctx.stroke();
    ctx.setLineDash([]);
    if (L.vis) {
      ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(q.fx, q.fy, 3 * DPR, 0, 6.3); ctx.fill();
      ctx.fillStyle = sel ? '#c2452d' : INK; ctx.beginPath(); ctx.arc(q.fx, q.fy, 1.7 * DPR, 0, 6.3); ctx.fill();
    }
  }
  for (const q of placed) {
    const L = q.L, sel = L === selected, cx = q.x + q.w / 2;
    let y = q.y;
    ctx.strokeStyle = 'rgba(255,250,232,0.92)';
    const ink = sel ? '#b23a24' : L.vis ? INK : 'rgba(42,49,84,0.72)';
    if (L.name) {
      ctx.font = FONT(L.size, L.type === 'place' && L.size >= 14.5 ? 700 : 600);
      ctx.lineWidth = 3.4 * DPR; ctx.strokeText(L.name, cx, y);
      ctx.fillStyle = ink; ctx.fillText(L.name, cx, y);
      y += L.size * DPR * 1.12;
    }
    if (L.sub) {
      ctx.font = FONT(L.subSize, 600, false);
      ctx.lineWidth = 3 * DPR; ctx.strokeText(L.sub, cx, y);
      ctx.fillStyle = sel ? '#b23a24' : 'rgba(42,49,84,0.86)'; ctx.fillText(L.sub, cx, y);
    }
  }
}
const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
function drawCompass(ppd) {
  const y = (insetTop + 52) * DPR, h = 25 * DPR, half = W / ppd / 2;
  ctx.fillStyle = 'rgba(251,243,220,0.8)'; ctx.fillRect(0, y, W, h);
  ctx.fillStyle = 'rgba(109,78,64,0.5)'; ctx.fillRect(0, y + h, W, DPR);
  const stepDeg = ppd * 5 > 9 * DPR ? 5 : 15;
  ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  for (let d = Math.ceil((az - half) / stepDeg) * stepDeg; d <= az + half; d += stepDeg) {
    const x = Math.round(W / 2 + (d - az) * ppd), m = mod(d, 360);
    if (m % 45 === 0) {
      ctx.font = FONT(m % 90 === 0 ? 14 : 11.5, 700, false);
      ctx.fillStyle = m === 0 ? '#c2452d' : INK;
      ctx.fillText(WINDS[m / 45], x, y + h - 7 * DPR);
      ctx.fillStyle = INK;
    } else ctx.fillRect(x, y + h - (m % 15 === 0 ? 11 : 6) * DPR, DPR, (m % 15 === 0 ? 11 : 6) * DPR);
  }
  // the lubber line and the bearing
  ctx.fillStyle = '#c2452d';
  ctx.beginPath(); ctx.moveTo(W / 2 - 5 * DPR, y); ctx.lineTo(W / 2 + 5 * DPR, y); ctx.lineTo(W / 2, y + 6 * DPR); ctx.fill();
  const txt = Math.round(mod(az, 360)) + '°';
  ctx.font = FONT(11.5, 700, false);
  const tw = ctx.measureText(txt).width + 12 * DPR;
  ctx.fillStyle = 'rgba(251,243,220,0.9)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(W / 2 - tw / 2, y + h + 3 * DPR, tw, 17 * DPR, 8 * DPR); else ctx.rect(W / 2 - tw / 2, y + h + 3 * DPR, tw, 17 * DPR);
  ctx.fill();
  ctx.fillStyle = INK; ctx.fillText(txt, W / 2, y + h + 15.5 * DPR);
}

function draw(t) {
  frameNo++;
  const ppd = W / fov, pv = ppd * V, y0 = H * HF + pitch * pv;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // sky
  const ys = y0 - SKY_HI * pv, ye = y0 - SKY_LO * pv;
  if (ys > 0) { ctx.fillStyle = SKY_TOP; ctx.fillRect(0, 0, W, Math.ceil(ys) + 1); }
  ctx.drawImage(skyTex, 0, 0, skyTex.width, skyTex.height, 0, ys, W, ye - ys);
  if (ye < H) { ctx.fillStyle = SKY_BOTTOM; ctx.fillRect(0, Math.floor(ye) - 1, W, H - ye + 2); }
  // sun
  {
    const dx = wrap180(meta.sun.az - az), r = 34 * ppd, sy = y0 - meta.sun.alt * 0.62 * pv;
    if (Math.abs(dx) * ppd < W / 2 + r && sy + r > 0) ctx.drawImage(sunTex, W / 2 + dx * ppd - r, sy - r, 2 * r, 2 * r);
  }
  drawClouds(ppd, pv, y0, t);
  if (view) {
    const lod = ppd > P0 * 5.2 ? 3 : ppd > P0 * 2.5 ? 2 : ppd > P0 * 1.12 ? 1 : 0;
    curLod = lod;
    const all = wantVisible(ppd, lod);
    if (queue.length) pump();
    for (let g = 2; g >= 0; g--) drawLand(g, ppd, pv, y0, lod);
    drawVillages(ppd, pv, y0);
    cam.W = W; cam.H = H; cam.az = az; cam.ppd = ppd; cam.V = V; cam.y0 = y0; cam.hx = hx;
    cam.bottomEl = -(H * (1 - HF)) / ((W / fov0) * V); cam.sizeK = portrait ? 1 : 0.6;
    meadow.draw(ctx, cam, t, props, reduce);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    layoutLabels(ppd, pv, y0);
    drawLabels();
    if (waiting && all) {
      let base = true;
      for (let tx = 0; tx < 8; tx++) if (!tiles.get('0:' + tx)?.ready) base = false;
      if (base) arrived();
    }
  }
  drawCompass(ppd);
}

// ---- interaction ---------------------------------------------------------------
const ptrs = new Map();
let drag = null, pinch = null, lastMoveT = 0, zoomTarget = 0, gyro = null;
const fovMin = 10, fovMax = () => (portrait ? 80 : 125);
function limits() {
  const pv = (W / fov) * V;
  pitch = clamp(pitch, Math.max(-12, (meadow ? meadow.bottom : -36) + 1.5 + (H * (1 - HF)) / pv), 30);
}
function zoomAt(newFov, px, py) {
  newFov = clamp(newFov, fovMin, fovMax());
  const ppd = W / fov, pv = ppd * V, a = az + (px - W / 2) / ppd, e = pitch + (H * HF - py) / pv;
  fov = newFov;
  const ppd2 = W / fov, pv2 = ppd2 * V;
  az = a - (px - W / 2) / ppd2; pitch = e - (H * HF - py) / pv2;
  limits(); dirty = true;
}
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX * DPR, y: e.clientY * DPR });
  closeMenu();
  if (ptrs.size === 1) { drag = { x: e.clientX * DPR, y: e.clientY * DPR, sx: e.clientX * DPR, sy: e.clientY * DPR, t: performance.now(), moved: 0 }; velAz = velPitch = 0; cv.classList.add('drag'); }
  else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, fov }; if (drag) drag.moved = 99;
  }
});
cv.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  const x = e.clientX * DPR, y = e.clientY * DPR, ppd = W / fov, pv = ppd * V, now = performance.now();
  if (ptrs.size === 1 && drag) {
    const dx = x - drag.x, dy = y - drag.y, dt = Math.max(1, now - lastMoveT) / 1000;
    drag.x = x; drag.y = y; drag.moved += Math.abs(dx) + Math.abs(dy);
    az -= dx / ppd; pitch += dy / pv; limits();
    if (now - lastMoveT < 100) { velAz = velAz * 0.6 + (-dx / ppd / dt) * 0.4; velPitch = velPitch * 0.6 + (dy / pv / dt) * 0.4; }
    lastMoveT = now; dirty = true;
  } else if (ptrs.size === 2 && pinch) {
    const before = [...ptrs.values()], mx0 = (before[0].x + before[1].x) / 2, my0 = (before[0].y + before[1].y) / 2;
    p.x = x; p.y = y;
    const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    az -= (mx - mx0) / ppd; pitch += (my - my0) / pv;
    zoomAt((pinch.fov * pinch.d) / d, mx, my);
  }
  p.x = x; p.y = y;
});
function up(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (ptrs.size === 1) { const p = [...ptrs.values()][0]; drag = { x: p.x, y: p.y, sx: p.x, sy: p.y, t: 0, moved: 99 }; velAz = velPitch = 0; }
  if (ptrs.size === 0 && drag) {
    cv.classList.remove('drag');
    const tap = drag.moved < 9 * DPR && performance.now() - drag.t < 500;
    if (tap) { velAz = velPitch = 0; onTap(drag.sx, drag.sy); }
    else if (performance.now() - lastMoveT > 90) velAz = velPitch = 0;
    drag = null;
  }
}
cv.addEventListener('pointerup', up);
cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', (e) => {
  e.preventDefault();
  const k = e.deltaMode === 1 ? 30 : 1;
  if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) { az += (e.deltaX * k * DPR) / (W / fov); dirty = true; return; }
  zoomAt(fov * Math.exp(e.deltaY * k * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX * DPR, e.clientY * DPR);
}, { passive: false });
addEventListener('keydown', (e) => {
  const s = fov * 0.12;
  if (e.key === 'ArrowLeft') velAz = -s * 4; else if (e.key === 'ArrowRight') velAz = s * 4;
  else if (e.key === 'ArrowUp') { pitch += fov * 0.03; limits(); } else if (e.key === 'ArrowDown') { pitch -= fov * 0.03; limits(); }
  else if (e.key === '+' || e.key === '=') zoomAt(fov / 1.25, W / 2, H * HF); else if (e.key === '-') zoomAt(fov * 1.25, W / 2, H * HF);
  else if (e.key === 'Escape') closeMenu(); else return;
  dirty = true;
});
function onTap(x, y) {
  const m = 7 * DPR;
  let hit = null;
  for (const q of placed) {
    if ((x > q.x - m && x < q.x + q.w + m && y > q.y - m && y < q.y + q.h + m) || Math.hypot(x - q.fx, y - q.fy) < 13 * DPR) { hit = q.L; break; }
  }
  if (hit) {
    selected = hit;
    card.querySelector('b').textContent = hit.name || fmtM(hit.alt);
    const what = hit.type === 'peak' ? 'cim' : KIND[hit.kind] || 'lloc';
    card.querySelector('span').textContent = `${what} · ${fmtM(hit.alt)} · a ${fmtKm(hit.km)} d’aquí${hit.vis ? '' : ' · amagat darrere la carena'}`;
    card.hidden = false;
  } else {
    const r = meadow && meadow.signRect(cam, props);
    if (r && x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) { openMenu(); return; }
    selected = null; card.hidden = true;
  }
  dirty = true;
}

// ---- signpost menu ----------------------------------------------------------------
function openMenu() { menu.hidden = false; postBtn.setAttribute('aria-expanded', 'true'); card.hidden = true; }
function closeMenu() { if (!menu.hidden) { menu.hidden = true; postBtn.setAttribute('aria-expanded', 'false'); } }
postBtn.addEventListener('click', () => (menu.hidden ? openMenu() : closeMenu()));
function buildMenu() {
  const ul = menu.querySelector('ul');
  for (const v of meta.views) {
    const li = document.createElement('li'), b = document.createElement('button'), n = document.createElement('b'), s = document.createElement('span');
    b.type = 'button'; b.dataset.id = v.id; n.textContent = v.name; s.textContent = `${v.sub} · ${fmtM(v.alt)}`;
    b.append(n, s); li.append(b); ul.append(li);
    b.addEventListener('click', () => { closeMenu(); if (v.id !== view?.id) loadView(v.id, false); });
  }
  if (coarse && 'DeviceOrientationEvent' in window) {
    gyroBtn.hidden = false;
    gyroBtn.addEventListener('click', toggleGyro);
  }
}
// look around by moving the phone
function onOrient(e) {
  if (e.alpha == null || !gyro) return;
  const heading = e.webkitCompassHeading != null ? e.webkitCompassHeading : 360 - e.alpha, tilt = e.beta ?? 90;
  if (gyro.h0 == null) { gyro.h0 = heading; gyro.a0 = az; gyro.b0 = tilt; gyro.p0 = pitch; gyro.h = heading; gyro.b = tilt; }
  gyro.h += wrap180(heading - gyro.h) * 0.25; gyro.b += (tilt - gyro.b) * 0.25;
  if (!drag && !pinch) { az = gyro.a0 + wrap180(gyro.h - gyro.h0); pitch = gyro.p0 + (gyro.b - gyro.b0) * 0.45; limits(); dirty = true; }
  else { gyro.h0 = null; }
}
async function toggleGyro() {
  if (gyro) { removeEventListener('deviceorientation', onOrient); gyro = null; gyroBtn.setAttribute('aria-pressed', 'false'); return; }
  try {
    if (typeof DeviceOrientationEvent.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') return;
  } catch { return; }
  gyro = { h0: null };
  addEventListener('deviceorientation', onOrient);
  gyroBtn.setAttribute('aria-pressed', 'true');
  closeMenu();
}

// ---- loop -------------------------------------------------------------------------
let raf = 0, lastT = 0, tick = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const moving = drag || pinch || Math.abs(velAz) > 0.02 || Math.abs(velPitch) > 0.02 || Math.abs(hx) > 0.3 || dirty || waiting;
  tick++;
  if (!moving && (reduce || tick & 1)) return; // idle: the clouds and the grass at half rate
  const dt = Math.min(0.05, (now - lastT) / 1000 || 0.016);
  lastT = now;
  if (!drag && !pinch) {
    if (Math.abs(velAz) > 0.02 || Math.abs(velPitch) > 0.02) {
      az += velAz * dt; pitch += velPitch * dt; limits();
      const f = Math.exp(-dt * 3.2);
      velAz *= f; velPitch *= f * f;
    } else velAz = velPitch = 0;
  }
  if (az > 720 || az < -360) az = mod(az, 360);
  // near things lean with the turn
  const target = reduce ? 0 : clamp(-velAz * (W / fov) * 0.02, -16 * DPR, 16 * DPR);
  hx += (target - hx) * Math.min(1, dt * 9);
  dirty = false;
  draw(now / 1000);
}
document.addEventListener('visibilitychange', () => {
  cancelAnimationFrame(raf);
  if (!document.hidden) { lastT = performance.now(); raf = requestAnimationFrame(frame); }
});
addEventListener('resize', () => {
  const flipped = measure();
  if (flipped && view) loadView(view.id, false);
  limits(); dirty = true;
});

// ---- go -----------------------------------------------------------------------------
measure();
startWorker();
meta = await (await fetch('pano/views.json')).json();
skyTex = makeSky(); sunTex = makeSun();
clouds = makeClouds(meta.sun.az, coarse ? 1 : 1.25);
buildMenu();
await loadView(qs.get('v') || meta.views[0].id, true);
raf = requestAnimationFrame(frame);
window.__pano = { set(a, f, p) { if (a != null) az = a; if (f) fov = f; if (p != null) pitch = p; limits(); dirty = true; }, go: (id) => loadView(id, false), get state() { return { az, fov, pitch, lod: curLod, tiles: tiles.size, mb: Math.round(tileBytes / 1048576) }; } };

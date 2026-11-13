// Mapa d'excursionista — a 1950s lithographic hiking map of the Cerdanya, drawn live
// from the DEM: brush hachures, oblique shading, contours, tints, rivers, paths, lettering.
import { drawSheet, makeLayout, FOXING } from './sheet.js';

const DPR = Math.min(2, window.devicePixelRatio || 1);
const W = 1280, H = 1024, W2 = 2560, H2 = 2048, TILE = 512;
const SERIF = "'Iowan Old Style','Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif";
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = document.getElementById('map');
const ctx = canvas.getContext('2d');
const card = document.getElementById('card');

// ---------------- data loading ----------------
async function bitmap(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
async function loadGrid(kind) {
  const c = new OffscreenCanvasOr(W, H), g = c.getContext('2d', { willReadFrequently: true });
  const jobs = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 4; y++) jobs.push(bitmap(`/tiles/v2/${kind}/11/${1032 + x}/${755 + y}.webp`).then((b) => g.drawImage(b, x * 256, y * 256)).catch(() => {}));
  await Promise.all(jobs);
  const d = g.getImageData(0, 0, W, H).data; const e = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return e;
}
function OffscreenCanvasOr(w, h) { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

let E, ES, Z11, Z12, WD, vec, layout;
const contours = []; // {pts:Float32Array, level, bbox}
const hach = new Map(); // k -> {data, off, BK, bw, bh, maxLen}
const hachPending = new Set(); const hstats = [];
let worker;

const HP = { // hachure parameters per LOD k (device px per unit = 2^k)
  '-1': { dh: 300, sp: 2.2, w0: 1.5, maxLen: 11, minSlope: 0.11, slopeRef: 0.72, sparse: 1 },
  0: { dh: 190, sp: 2.3, w0: 1.65, maxLen: 14, minSlope: 0.105, slopeRef: 0.72, sparse: 1 },
  1: { dh: 140, sp: 2.8, w0: 2.0, maxLen: 20, minSlope: 0.10, slopeRef: 0.72 },
  2: { dh: 100, sp: 3.4, w0: 2.4, maxLen: 26, minSlope: 0.095, slopeRef: 0.72 },
  3: { dh: 70, sp: 3.8, w0: 2.6, maxLen: 34, minSlope: 0.09, slopeRef: 0.72 },
  4: { dh: 45, sp: 4.2, w0: 2.8, maxLen: 44, minSlope: 0.085, slopeRef: 0.72 },
};
const KMIN = -1, KMAX = 4;

function smoothstep(a, b, x) { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); }

async function init() {
  const [dem, land, v] = await Promise.all([
    loadGrid('dem'),
    bitmap('data/land.webp'),
    fetch('data/vec.json').then((r) => r.json()),
  ]);
  E = dem; vec = v;
  // land channels at z12
  const lc = makeCanvas(W2, H2), lg = lc.getContext('2d', { willReadFrequently: true }); lg.drawImage(land, 0, 0);
  const ld = lg.getImageData(0, 0, W2, H2).data;
  Z12 = new Uint8Array(W2 * H2 * 4); WD = new Uint8Array(W2 * H2);
  for (let i = 0; i < W2 * H2; i++) {
    const r = ld[i * 4], g = ld[i * 4 + 1], b = ld[i * 4 + 2];
    Z12[i * 4] = g > 0 ? 255 : 0; Z12[i * 4 + 1] = r; Z12[i * 4 + 2] = g > 1 ? g : 0; Z12[i * 4 + 3] = b >= 100 ? 255 : 0;
    WD[i] = b >= 100 ? b - 100 : 0;
  }
  { // the little Estany de Puigcerdà is too small for the classifier: add it by hand
    const lx = (((1.9312 + 180) / 360 * 2048 - 1032) * 256) * 2, ly = 2 * ((0.5 - Math.log((1 + Math.sin(42.4357 * Math.PI / 180)) / (1 - Math.sin(42.4357 * Math.PI / 180))) / (4 * Math.PI)) * 2048 - 755) * 256;
    for (let y = Math.floor(ly - 6); y <= ly + 6; y++) for (let x = Math.floor(lx - 8); x <= lx + 8; x++) { const q = ((x - lx) / 5.2) ** 2 + ((y - ly) / 3.0) ** 2; if (q <= 1) { const i = y * W2 + x; Z12[i * 4 + 3] = 255; WD[i] = Math.round((1 - Math.sqrt(q)) * 3.2 * 8); } }
  }
  // smoothed DEM (two 1-2-1 passes) for relief
  ES = new Float32Array(E);
  const tmp = new Float32Array(W * H);
  for (let pass = 0; pass < 1; pass++) {
    for (let y = 0; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; tmp[i] = (ES[i - 1] + 2 * ES[i] + ES[i + 1]) / 4; }
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; ES[i] = (tmp[i - W] + 2 * tmp[i] + tmp[i + W]) / 4; }
  }
  // valid relief mask: inside the outline (z12 inside, any in 2x2) dilated by ~1 unit, and real elevation
  const OK = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let any = 0; for (let dy = -1; dy <= 2 && !any; dy++) for (let dx = -1; dx <= 2; dx++) { const X = 2 * x + dx, Y = 2 * y + dy; if (X >= 0 && Y >= 0 && X < W2 && Y < H2 && Z12[(Y * W2 + X) * 4]) { any = 1; break; } }
    const i = y * W + x; OK[i] = any && E[i] > 5 && E[i - 1] > 5 && E[i + 1] > 5 && E[i - W] > 5 && E[i + W] > 5 ? 1 : 0;
  }
  // z11 interleaved: [shadow, highlight, alpine, snow]
  Z11 = new Uint8Array(W * H * 4);
  const PX = 56.3, Lx = -0.55, Ly = -0.62, Lz = 0.56; const ln = Math.hypot(Lx, Ly, Lz);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (E[i] < 5) continue;
    const gx = (ES[i + 1] - ES[i - 1]) / (2 * PX), gy = (ES[i + W] - ES[i - W]) / (2 * PX);
    const n = Math.hypot(gx, gy, 1); const il = (-gx * Lx - gy * Ly + Lz) / (n * ln); const flat = Lz / ln;
    const sl = Math.hypot(gx, gy);
    Z11[i * 4] = 255 * Math.min(1, Math.max(0, (flat - il) * 1.25 + sl * 0.12));
    Z11[i * 4 + 1] = 255 * Math.min(1, Math.max(0, (il - flat) * 1.4));
    Z11[i * 4 + 2] = 255 * smoothstep(2150, 2500, ES[i]);
    const lap = ES[i - 1] + ES[i + 1] + ES[i - W] + ES[i + W] - 4 * ES[i];
    Z11[i * 4 + 3] = 255 * (smoothstep(2520, 2700, ES[i]) * smoothstep(0.15, 0.4, gy) * smoothstep(0, 6, lap));
  }
  layout = makeLayout(vec, innerWidth / innerHeight);
  makePaper();
  prepVector();
  worker = new Worker('worker.js');
  worker.onmessage = onWorker;
  worker.postMessage({ type: 'init', W, H, E: ES, OK });
  worker.postMessage({ type: 'contours', id: 'c100', levels: Array.from({ length: 21 }, (_, i) => 900 + i * 100) });
  resize();
  fitInitial();
  requestHachures(lodFor(view.s));
  schedule();
}

function onWorker(ev) {
  const m = ev.data;
  if (m.type === 'contours') {
    for (let i = 0; i < m.meta.length; i += 3) {
      const o = m.meta[i], n = m.meta[i + 1], level = m.meta[i + 2];
      let p = m.pts.subarray(o, o + n);
      p = chaikin(p, 1);
      for (let c = 0; c < p.length - 2; c += 2 * 48) { const q = p.subarray(c, Math.min(p.length, c + 2 * 49)); contours.push({ pts: q, level, bbox: bboxOf(q) }); }
    }
    invalidateTiles();
  }
  if (m.type === 'hachures') { const key = m.rk || m.k; hach.set(key, m); hachPending.delete(key); hstats.push([m.k, m.count, Math.round(m.ms)]); console.log('hachures k', m.k, m.count, Math.round(m.ms) + 'ms'); schedule(); }
}
// k <= 2: one global set. k >= 3: regional sets (fixed grid of regions), computed on demand around the view.
const RSZ = { 3: 160, 4: 96 };
function regionKey(k, rx, ry) { return k + '/' + rx + '/' + ry; }
function requestHachures(k) {
  if (k <= 2) { if (hach.has(k) || hachPending.has(k)) return; hachPending.add(k); worker.postMessage({ type: 'hachures', id: k, k, P: HP[k] }); return; }
  const rs = RSZ[k]; const m = 30;
  const wx0 = view.cx - cw / 2 / view.s - m, wx1 = view.cx + cw / 2 / view.s + m, wy0 = view.cy - ch / 2 / view.s - m, wy1 = view.cy + ch / 2 / view.s + m;
  for (let ry = Math.floor(wy0 / rs); ry <= Math.floor(wy1 / rs); ry++) for (let rx = Math.floor(wx0 / rs); rx <= Math.floor(wx1 / rs); rx++) {
    const key = regionKey(k, rx, ry); if (hach.has(key) || hachPending.has(key)) continue;
    if ((rx + 1) * rs < 0 || ry * rs > H || rx * rs > W || (ry + 1) * rs < 0) { hach.set(key, null); continue; }
    hachPending.add(key); worker.postMessage({ type: 'hachures', id: key, k, P: HP[k], R: [rx * rs, ry * rs, (rx + 1) * rs, (ry + 1) * rs], rk: key });
  }
}
function hachSets(k, x0, y0, x1, y1) { // all stroke sets needed for a world box, or null if some are pending
  if (k <= 2) { const h = hach.get(k); return h ? [h] : null; }
  const rs = RSZ[k], out = [];
  for (let ry = Math.floor(y0 / rs); ry <= Math.floor(y1 / rs); ry++) for (let rx = Math.floor(x0 / rs); rx <= Math.floor(x1 / rs); rx++) {
    const key = regionKey(k, rx, ry); if (!hach.has(key)) return null; const h = hach.get(key); if (h) out.push(h);
  }
  return out;
}

function chaikin(p, iters) {
  let a = p; const closed = a[0] === a[a.length - 2] && a[1] === a[a.length - 1];
  for (let it = 0; it < iters; it++) {
    const n = a.length / 2; if (n < 3) return a;
    const b = new Float32Array((n - 1) * 4 + 4); let o = 0;
    if (!closed) { b[o++] = a[0]; b[o++] = a[1]; }
    for (let k = 0; k < n - 1; k++) { const x0 = a[2 * k], y0 = a[2 * k + 1], x1 = a[2 * k + 2], y1 = a[2 * k + 3]; b[o++] = 0.75 * x0 + 0.25 * x1; b[o++] = 0.75 * y0 + 0.25 * y1; b[o++] = 0.25 * x0 + 0.75 * x1; b[o++] = 0.25 * y0 + 0.75 * y1; }
    if (!closed) { b[o++] = a[a.length - 2]; b[o++] = a[a.length - 1]; } else { b[o++] = b[0]; b[o++] = b[1]; }
    a = b.subarray(0, o);
  }
  return a;
}
function bboxOf(p) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { const x = p[i], y = p[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return [x0, y0, x1, y1]; }

// ---------------- vector preparation ----------------
let rivers = [], roads = [], paths = [], outline = [], frontier = [], villages = [], peaks = [], spots = [], lakes = [];
let rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function prepVector() {
  for (const r of vec.rivers) {
    const n = r.length / 3; const p = new Float32Array(n * 2), a = new Float32Array(n);
    for (let i = 0; i < n; i++) { p[i * 2] = r[i * 3]; p[i * 2 + 1] = r[i * 3 + 1]; a[i] = r[i * 3 + 2]; }
    // smooth geometry; carry accumulation by nearest index
    if (n > 2 && a[n - 1] > a[n - 2] * 3) a[n - 1] = a[n - 2]; // junction vertex belongs to the receiving river
    const s = chaikin(chaikin(p, 1), 1); const sa = new Float32Array(s.length / 2);
    for (let i = 0; i < sa.length; i++) sa[i] = a[Math.min(n - 1, Math.round(i * (n - 1) / Math.max(1, sa.length - 1)))];
    const flat = new Uint8Array(sa.length);
    for (let i = 0; i < sa.length; i++) { const x = Math.round(s[i * 2]), y = Math.round(s[i * 2 + 1]); const j = Math.min(H - 2, Math.max(1, y)) * W + Math.min(W - 2, Math.max(1, x)); const g = Math.hypot(ES[j + 2] - ES[j - 2], ES[j + 2 * W] - ES[j - 2 * W]) / (4 * 56.3); flat[i] = g < 0.035 && sa[i] < 12000 ? 1 : 0; }
    // once a small stream reaches the plain it sinks into the meadows (DEM channels there are artefacts)
    for (let i = 1; i < sa.length; i++) if (flat[i - 1] && sa[i] < 12000) flat[i] = 1;
    rivers.push({ pts: s, acc: sa, flat, max: a[n - 1], bbox: bboxOf(s) });
  }
  rivers.sort((a, b) => a.max - b.max);
  roads = vec.roads.map((r) => { const p = chaikin(new Float32Array(r), 1); return { pts: p, bbox: bboxOf(p) }; });
  paths = vec.paths.map((r) => { const p = chaikin(new Float32Array(r), 1); return { pts: p, bbox: bboxOf(p) }; });
  outline = vec.outline.map((r) => { const p = new Float32Array(r); return { pts: p, bbox: bboxOf(p) }; });
  frontier = vec.frontier.map((r) => { const p = new Float32Array(r); return { pts: p, bbox: bboxOf(p) }; });
  lakes = vec.lakes;
  peaks = vec.peaks; spots = vec.spots;
  // villages: little black blocks oriented along the contour, plus church
  for (const v of vec.villages) {
    if (v.x < 0 || v.y < 0 || v.x >= W || v.y >= H) continue;
    const R = rng(hashStr(v.name));
        const i = Math.round(v.y) * W + Math.round(v.x);
    const gx = ES[i + 1] - ES[i - 1], gy = ES[i + W] - ES[i - W];
    const ang = Math.atan2(gy, gx) + Math.PI / 2 + (R() - 0.5) * 0.5;
    const blocks = []; const spread = v.pr >= 4 ? 13 : v.pr === 3 ? 6.5 : v.pr === 2 ? 3.4 : (v.kind === 'neighbourhood' ? 1.2 : 1.7);
    const cell = v.pr >= 4 ? 1.25 : v.pr === 3 ? 1.05 : 0.9; const ca = Math.cos(ang), sa2 = Math.sin(ang);
    const nC = Math.ceil(spread / cell) + 1;
    for (let gy = -nC; gy <= nC; gy++) for (let gx = -nC; gx <= nC; gx++) {
      const lx = gx * cell * 1.15 + (gy & 1) * cell * 0.4, ly = gy * cell * 0.95;
      const rr = Math.hypot(lx / 1.25, ly / 0.85) / spread; if (rr > 1) continue;
      const pfill = (v.pr >= 4 ? 0.95 : 0.85) * (1 - rr * rr) + 0.05; if (R() > pfill) continue;
      const x = v.x + lx * ca - ly * sa2 + (R() - 0.5) * 0.25, y = v.y + lx * sa2 + ly * ca + (R() - 0.5) * 0.25;
      blocks.push([x, y, cell * (0.55 + R() * 0.45), cell * (0.4 + R() * 0.35), ang + (R() < 0.18 ? Math.PI / 2 : 0) + (R() - 0.5) * 0.12]);
    }
    if (!blocks.length) blocks.push([v.x, v.y, 0.6, 0.45, ang]);
    villages.push({ ...v, blocks, ang, church: v.pr >= 2 || v.kind === 'village' });
  }
}

// ---------------- view ----------------
const view = { s: 1, cx: 640, cy: 480 }; // s = css px per world unit; cx,cy world centre
let cw = 0, ch = 0;
function resize() {
  cw = innerWidth; ch = innerHeight;
  canvas.width = Math.round(cw * DPR); canvas.height = Math.round(ch * DPR);
  canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
  schedule();
}
function fitInitial() {
  const S = layout.sheet; const top = 40; // room for the chrome
  if (cw / ch < 0.9) {
    // portrait: fit the sheet height, centre on the valley
    view.s = Math.min((ch - top - 10) / (S.y1 - S.y0), cw / layout.initWidth);
    view.cx = layout.initCx; view.cy = (S.y0 + S.y1) / 2 - (top / 2) / view.s;
  } else {
    view.s = Math.min((cw - 40) / (S.x1 - S.x0), (ch - top - 30) / (S.y1 - S.y0));
    view.cx = (S.x0 + S.x1) / 2; view.cy = (S.y0 + S.y1) / 2 - (top / 2) / view.s;
  }
  view.sMin = view.s * 0.8; view.sMax = 22 / DPR;
}
function lodFor(s) { return Math.max(KMIN, Math.min(KMAX, Math.floor(Math.log2(s * DPR) + 0.62))); }
const w2sx = (x) => (x - view.cx) * view.s + cw / 2;
const w2sy = (y) => (y - view.cy) * view.s + ch / 2;

// ---------------- tiles ----------------
const tiles = new Map(); // key -> {canvas, k, tx, ty, used}
const queue = [];
let frameTick = 0;
function invalidateTiles() { for (const t of tiles.values()) t.stale = true; schedule(); }
function tileKey(k, tx, ty) { return k + ':' + tx + ':' + ty; }

const tstats = { n: 0, ms: 0, max: 0 };
function renderTile(k, tx, ty) {
  const T0 = performance.now();
  const d = 2 ** k, tw = TILE / d, u0 = tx * tw, v0 = ty * tw;
  const key = tileKey(k, tx, ty);
  let t = tiles.get(key);
  const c = t ? t.canvas : makeCanvas(TILE, TILE);
  const g = c.getContext('2d', { willReadFrequently: true });
  const img = g.createImageData(TILE, TILE);
  const A0 = performance.now();
  basePixels(img.data, u0, v0, d);
  g.putImageData(img, 0, 0);
  const A1 = performance.now();
  g.setTransform(d, 0, 0, d, -u0 * d, -v0 * d);
  drawVectors(g, k, d, u0, v0, tw);
  const A2 = performance.now();
  drawSheet(g, layout, d, u0, v0, tw, SERIF);
  tstats.base = (tstats.base || 0) + A1 - A0; tstats.vec = (tstats.vec || 0) + A2 - A1; tstats.sheet = (tstats.sheet || 0) + performance.now() - A2;
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (!t) { t = { canvas: c, k, tx, ty }; tiles.set(key, t); }
  t.stale = false; t.used = frameTick;
  const dt = performance.now() - T0; tstats.n++; tstats.ms += dt; tstats.max = Math.max(tstats.max, dt);
  // LRU trim
  if (tiles.size > 70) { const arr = [...tiles.entries()].sort((a, b) => a[1].used - b[1].used); for (let i = 0; i < arr.length - 70; i++) tiles.delete(arr[i][0]); }
}

// hash noise
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy); const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), e = hash2(ix + 1, iy + 1); return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + e * ux) * uy; }

// misregistration of the colour plates (device px)
const REG_G = [0.9, -0.55], REG_B = [-0.6, 0.7];
const PAPER = [244, 234, 206];
let PT = null, PTW = 0, WOOD = null, WOOD0 = 0;
function makePaper() {
  const S = layout.sheet; PTW = Math.ceil(S.x1 - S.x0) + 2; const ph = Math.ceil(S.y1 - S.y0) + 2;
  PT = new Uint8Array(PTW * ph);
  for (let y = 0; y < ph; y++) for (let x = 0; x < PTW; x++) { const u = S.x0 + x, v = S.y0 + y; PT[y * PTW + x] = Math.min(255, 255 * (vnoise(u * 0.012, v * 0.012) * 0.75 + vnoise(u * 0.06 + 7, v * 0.06) * 0.3)); }
  WOOD0 = S.y0 - 1200; WOOD = new Float32Array((S.y1 - S.y0 + 2400) * 4);
  for (let i = 0; i < WOOD.length; i++) { const v = WOOD0 + i / 4; WOOD[i] = vnoise(3.1, v * 0.9) * 0.6 + vnoise(9.7, v * 2.7) * 0.4; }
}
function basePixels(out, u0, v0, d) {
  const inv = 1 / d, S = layout.sheet;
  const gOx = REG_G[0] * inv * 2, gOy = REG_G[1] * inv * 2; // in z12 px
  const bOx = REG_B[0] * inv * 2, bOy = REG_B[1] * inv * 2;
  // coarse paper noise sampled on a world lattice
  for (let py = 0; py < TILE; py++) {
    const v = v0 + (py + 0.5) * inv;
    let o = py * TILE * 4;
    for (let px = 0; px < TILE; px++, o += 4) {
      const u = u0 + (px + 0.5) * inv;
      if (u < S.x0 || u > S.x1 || v < S.y0 || v > S.y1) {
        // desk: worn walnut table
        const wi = Math.max(0, Math.min(WOOD.length - 1, ((v - WOOD0) * 4) | 0));
        const gr = WOOD[wi] * 0.6 + vnoise(u * 0.03, v * 0.02) * 0.4;
        const ring = 0.5 + 0.5 * Math.sin(u * 0.05 + gr * 7);
        out[o] = 92 + ring * 18 + gr * 14; out[o + 1] = 66 + ring * 12 + gr * 9; out[o + 2] = 44 + ring * 7 + gr * 6; out[o + 3] = 255; continue;
      }
      // paper: tone + stains + grain + edge ageing
      const PXf = u - S.x0, PYf = v - S.y0; const pxi = PXf | 0, pyi = PYf | 0, pax = PXf - pxi, pay = PYf - pyi, pi = pyi * PTW + pxi;
      const tone = ((PT[pi] * (1 - pax) + PT[pi + 1] * pax) * (1 - pay) + (PT[pi + PTW] * (1 - pax) + PT[pi + PTW + 1] * pax) * pay) / 255;
      const big = tone, mid = tone * 0.5;
      const grain = hash2(Math.floor(u * d * 0.9), Math.floor(v * d * 0.9)) - 0.5;
      const fib = hash2(Math.floor(u * d * 0.25) + 7, Math.floor(v * d * 0.9)) - 0.5;
      const edge = Math.min(u - S.x0, S.x1 - u, v - S.y0, S.y1 - v);
      const age = 1 - smoothstep(0, 28, edge);
      let r = PAPER[0] - big * 10 - mid * 5 + grain * 7 + fib * 4 - age * 14;
      let g = PAPER[1] - big * 12 - mid * 6 + grain * 7 + fib * 4 - age * 22;
      let b = PAPER[2] - big * 18 - mid * 9 + grain * 6 + fib * 3 - age * 40;
      // z12 land sample
      let X = u * 2 - 0.5, Y = v * 2 - 0.5;
      if (X >= 0 && Y >= 0 && X < W2 - 1 && Y < H2 - 1) {
        let ix = X | 0, iy = Y | 0, ax = X - ix, ay = Y - iy; let i = (iy * W2 + ix) * 4;
        const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay, R2 = W2 * 4;
        const inside = (Z12[i] * w00 + Z12[i + 4] * w10 + Z12[i + R2] * w01 + Z12[i + R2 + 4] * w11) / 255;
        if (inside > 0.02) {
          const rock = (Z12[i + 2] * w00 + Z12[i + 6] * w10 + Z12[i + R2 + 2] * w01 + Z12[i + R2 + 6] * w11) / 255;
          // z11 relief sample
          const Xs = u - 0.5, Ys = v - 0.5; const jx = Xs | 0, jy = Ys | 0, bx = Xs - jx, by = Ys - jy; const j = (jy * W + jx) * 4, R1 = W * 4;
          const q00 = (1 - bx) * (1 - by), q10 = bx * (1 - by), q01 = (1 - bx) * by, q11 = bx * by;
          const sh = (Z11[j] * q00 + Z11[j + 4] * q10 + Z11[j + R1] * q01 + Z11[j + R1 + 4] * q11) / 255;
          const hl = (Z11[j + 1] * q00 + Z11[j + 5] * q10 + Z11[j + R1 + 1] * q01 + Z11[j + R1 + 5] * q11) / 255;
          const alp = (Z11[j + 2] * q00 + Z11[j + 6] * q10 + Z11[j + R1 + 2] * q01 + Z11[j + R1 + 6] * q11) / 255;
          const snow = (Z11[j + 3] * q00 + Z11[j + 7] * q10 + Z11[j + R1 + 3] * q01 + Z11[j + R1 + 7] * q11) / 255;
          // meadow tint (pale cream-green), warmer buff on the high pastures
          let mr = 229 - alp * 2, mg = 233 - alp * 6, mb = 186 + alp * 6;
          const fold = inside > 0.5 ? 1 : inside * 2;
          r += (mr - r) * 0.75 * fold; g += (mg - g) * 0.75 * fold; b += (mb - b) * 0.75 * fold;
          // green plate (offset): forest tint with ink-pooled edge
          const GX = X + gOx, GY = Y + gOy; const kx = GX | 0, ky = GY | 0, cx2 = GX - kx, cy2 = GY - ky; const kk = (ky * W2 + kx) * 4;
          const f = (Z12[kk + 1] * (1 - cx2) * (1 - cy2) + Z12[kk + 5] * cx2 * (1 - cy2) + Z12[kk + R2 + 1] * (1 - cx2) * cy2 + Z12[kk + R2 + 5] * cx2 * cy2) / 255;
          const fm = smoothstep(0.40, 0.47, f) * fold, fe = fm * (1 - smoothstep(0.47, 0.6, f));
          r += (160 - r) * fm * 0.85 - fe * 16; g += (204 - g) * fm * 0.85 - fe * 8; b += (134 - b) * fm * 0.85 - fe * 16;
          // rock: grey-buff with stipple
          const rk = smoothstep(0.42, 0.62, rock) * fold * (1 - fm);
          if (rk > 0) { const st = hash2(Math.floor(u * d * 0.5), Math.floor(v * d * 0.5)) < 0.07 * rk ? 1 : 0; r += (236 - r) * rk * 0.65 - st * 34; g += (222 - g) * rk * 0.65 - st * 38; b += (204 - b) * rk * 0.65 - st * 36; }
          // snow patches: white with blue stipple rim
          const sn = smoothstep(0.35, 0.5, snow) * fold;
          if (sn > 0) { const rim = sn * (1 - smoothstep(0.5, 0.75, snow)); r += (240 - r) * sn - rim * 70; g += (244 - g) * sn - rim * 40; b += (244 - b) * sn - rim * 10; }
          // oblique shading: grey-violet in shadow, warm cream on lit slopes
          const sk = sh * 0.6 * fold;
          r += (138 - r) * sk; g += (136 - g) * sk; b += (186 - b) * sk;
          const hk = hl * 0.5 * fold; r += (255 - r) * hk; g += (247 - g) * hk; b += (222 - b) * hk;
          // blue plate (offset): lakes with shoreline ruling
          const BX = X + bOx, BY = Y + bOy; const lx = BX | 0, ly = BY | 0, ex = BX - lx, ey = BY - ly; const ll = (ly * W2 + lx) * 4;
          const wa = (Z12[ll + 3] * (1 - ex) * (1 - ey) + Z12[ll + 7] * ex * (1 - ey) + Z12[ll + R2 + 3] * (1 - ex) * ey + Z12[ll + R2 + 7] * ex * ey) / 255;
          if (wa > 0.05) {
            const wm = smoothstep(0.42, 0.58, wa);
            const dist = (WD[ly * W2 + lx] / 8 / 2 + 0.25) * d; // device px from shore
            let rule = 0; const rl = [2.2, 4.8, 7.8, 11.4, 15.6];
            for (let q = 0; q < rl.length; q++) { const z = dist - rl[q] * (DPR / 2 + 0.5); rule = Math.max(rule, Math.exp(-z * z * 1.4) * (1 - q * 0.17)); }
            const shore = smoothstep(0.25, 0.5, wa) * (1 - smoothstep(0.5, 0.8, wa));
            r += (172 - r) * wm - rule * wm * 70 - shore * 110; g += (210 - g) * wm - rule * wm * 45 - shore * 70; b += (226 - b) * wm - rule * wm * 18 - shore * 20;
          }
        }
      }
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }
}

function intersects(bb, x0, y0, x1, y1, m = 0) { return bb[2] >= x0 - m && bb[0] <= x1 + m && bb[3] >= y0 - m && bb[1] <= y1 + m; }
function polyPath(g, p) { g.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); }

function drawVectors(g, k, d, u0, v0, tw) {
  const x1 = u0 + tw, y1 = v0 + tw, px = 1 / d; // one device px in world units
  g.lineCap = 'round'; g.lineJoin = 'round';
  // ---- contours (brown plate) ----
  const showC = d >= 1.4;
  if (contours.length) {
    g.strokeStyle = 'rgba(166,118,72,0.55)';
    for (const pass of [0, 1]) {
      g.beginPath(); let any = false;
      for (const c of contours) {
        const idx = c.level % 500 === 0;
        if ((pass === 1) !== idx) continue;
        if (!idx && !showC) continue;
        if (!intersects(c.bbox, u0, v0, x1, y1, 1)) continue;
        polyPath(g, c.pts); any = true;
      }
      g.lineWidth = (pass ? Math.min(1.6, 0.7 + d * 0.12) : Math.min(1, 0.45 + d * 0.06)) * px * (DPR > 1 ? 1.2 : 1);
      if (pass === 1) g.strokeStyle = d >= 1.4 ? 'rgba(150,100,60,0.7)' : 'rgba(150,100,60,0.4)';
      if (any) g.stroke();
    }
  }
  // ---- hachures ----
  const sets = hachSets(k, u0 - 32, v0 - 32, x1 + 32, y1 + 32) || [];
  const inks = [new Path2D(), new Path2D(), new Path2D()];
  for (const hh of sets) {
    const { data, off, BK, bw, bh, maxLen } = hh;
    const bx0 = Math.max(0, Math.floor((u0 - maxLen) / BK)), bx1 = Math.min(bw - 1, Math.floor((x1 + maxLen) / BK));
    const by0 = Math.max(0, Math.floor((v0 - maxLen) / BK)), by1 = Math.min(bh - 1, Math.floor((y1 + maxLen) / BK));
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) {
      const b = by * bw + bx; let o = off[b]; const e = off[b + 1];
      while (o < e) {
        const n = data[o], w = data[o + 1] * px, ink = data[o + 2]; const p0 = o + 3; o = p0 + n * 2;
        const sx = data[p0], sy = data[p0 + 1];
        if (sx < u0 - maxLen || sx > x1 + maxLen || sy < v0 - maxLen || sy > y1 + maxLen) continue;
        strokePoly(inks[ink], data, p0, n, w, ink, px);
      }
    }
  }
  if (sets.length) {
    g.fillStyle = 'rgba(122,94,72,0.80)'; g.fill(inks[0]);
    g.fillStyle = 'rgba(100,76,60,0.86)'; g.fill(inks[1]);
    g.fillStyle = 'rgba(58,44,42,0.86)'; g.fill(inks[2]);
  }
  // ---- tree symbols ----
  if (k >= 1) drawTrees(g, k, d, u0, v0, x1, y1, px);
  // ---- rivers (blue plate) ----
  const amin = k <= -1 ? 2500 : k === 0 ? 1200 : k === 1 ? 400 : k === 2 ? 180 : 90;
  const bo = [REG_B[0] * px, REG_B[1] * px];
  g.save(); g.translate(bo[0], bo[1]);
  const thin = new Map(), dbl = new Map();
  const add = (map, q, p, i, cont) => { let P = map.get(q); if (!P) { P = new Path2D(); map.set(q, P); } if (!cont) P.moveTo(p[i * 2], p[i * 2 + 1]); P.lineTo(p[i * 2 + 2], p[i * 2 + 3]); };
  for (const r of rivers) {
    if (!intersects(r.bbox, u0, v0, x1, y1, 3)) continue;
    const p = r.pts, a = r.acc; let lastQ = -1, lastD = false, lastI = -2;
    for (let i = 0; i < a.length - 1; i++) {
      if (a[i] < amin || r.flat[i]) continue;
      const sx = p[i * 2], sy = p[i * 2 + 1]; if (sx < u0 - 4 || sx > x1 + 4 || sy < v0 - 4 || sy > y1 + 4) { lastI = -2; continue; }
      const dbl2 = isDouble(a[i], d); const q = Math.round(riverW(a[i], d) * 4) / 4;
      add(dbl2 ? dbl : thin, q, p, i, q === lastQ && dbl2 === lastD && lastI === i - 1);
      lastQ = q; lastD = dbl2; lastI = i;
    }
  }
  g.strokeStyle = 'rgb(66,128,186)';
  for (const [q, P] of thin) { g.lineWidth = q * px; g.stroke(P); }
  g.strokeStyle = 'rgb(40,92,156)';
  for (const [q, P] of dbl) { g.lineWidth = q * px; g.stroke(P); }
  g.strokeStyle = 'rgb(168,208,232)';
  for (const [q, P] of dbl) { g.lineWidth = (q - Math.max(1.6, q * 0.3)) * px; g.stroke(P); }
  g.restore();
  // ---- red paths ----
  g.strokeStyle = 'rgba(196,58,40,0.9)';
  g.lineWidth = Math.min(2.2, 0.9 + d * 0.15) * px; g.setLineDash([6 * px, 3.5 * px]);
  g.beginPath(); for (const r of roads) if (intersects(r.bbox, u0, v0, x1, y1, 1)) polyPath(g, r.pts); g.stroke();
  g.lineWidth = Math.min(1.8, 0.8 + d * 0.12) * px; g.setLineDash([1.6 * px, 2.6 * px]);
  g.beginPath(); for (const r of paths) if (intersects(r.bbox, u0, v0, x1, y1, 1)) polyPath(g, r.pts); g.stroke();
  g.setLineDash([]);
  // ---- boundary: soft rose ribbon + dotted line; frontier dash-cross ----
  g.strokeStyle = 'rgba(214,120,128,0.20)'; g.lineWidth = Math.max(7 * px, 1.6);
  g.beginPath(); for (const r of outline) if (intersects(r.bbox, u0, v0, x1, y1, 4)) polyPath(g, r.pts); g.stroke();
  g.strokeStyle = 'rgba(70,52,60,0.85)'; g.lineWidth = 1.3 * px; g.setLineDash([0.1 * px, 3.2 * px]); g.lineWidth = 1.7 * px;
  g.beginPath(); for (const r of outline) if (intersects(r.bbox, u0, v0, x1, y1, 2)) polyPath(g, r.pts); g.stroke();
  g.strokeStyle = 'rgba(60,44,52,0.75)'; g.lineWidth = 1.1 * px; g.setLineDash([7 * px, 2.5 * px, 1 * px, 2.5 * px]);
  g.beginPath(); for (const r of frontier) if (intersects(r.bbox, u0, v0, x1, y1, 2)) polyPath(g, r.pts); g.stroke();
  g.setLineDash([]);
  // ---- villages (black plate) ----
  for (const v of villages) {
    if (v.x < u0 - 6 || v.x > x1 + 6 || v.y < v0 - 6 || v.y > y1 + 6) continue;
    if (v.pr < 2 && d < 1.4) continue;
    g.fillStyle = 'rgba(36,30,28,0.92)';
    const minB = 1.1 * px;
    for (const [x, y, bw, bh, a] of v.blocks) {
      const ww = Math.max(minB, bw), hh2 = Math.max(minB * 0.8, bh);
      g.save(); g.translate(x, y); g.rotate(a); g.fillRect(-ww / 2, -hh2 / 2, ww, hh2); g.restore();
    }
    if (v.church && d >= 0.9) { // church: small circle with cross
      const r = Math.max(1.6 * px, 0.28), cx = v.x + Math.cos(v.ang) * 0.2, cy = v.y - Math.max(5 * px, 0.9);
      g.strokeStyle = 'rgba(36,30,28,0.92)'; g.lineWidth = 0.9 * px;
      g.beginPath(); g.moveTo(cx, cy - r * 1.8); g.lineTo(cx, cy + r * 1.2); g.moveTo(cx - r * 0.9, cy - r * 0.8); g.lineTo(cx + r * 0.9, cy - r * 0.8); g.stroke();
    }
  }
  // ---- spot heights ----
  g.fillStyle = 'rgba(36,30,28,0.95)';
  for (const p of peaks) { if (p.x < u0 - 2 || p.x > x1 + 2 || p.y < v0 - 2 || p.y > y1 + 2) continue; g.beginPath(); g.arc(p.x, p.y, 1.5 * px, 0, 6.283); g.fill(); g.lineWidth = 0.8 * px; g.strokeStyle = 'rgba(36,30,28,0.9)'; tri(g, p.x, p.y, 4.2 * px); }
  if (d >= 1.4) for (const p of spots) { if (p.x < u0 - 2 || p.x > x1 + 2 || p.y < v0 - 2 || p.y > y1 + 2) continue; g.beginPath(); g.arc(p.x, p.y, 1.1 * px, 0, 6.283); g.fill(); }
  // ---- foxing (age spots), multiply ----
  g.globalCompositeOperation = 'multiply';
  for (const f of FOXING) {
    if (f.x < u0 - f.r || f.x > x1 + f.r || f.y < v0 - f.r || f.y > y1 + f.r) continue;
    const gr = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
    gr.addColorStop(0, `rgba(196,150,96,${f.a * 0.6})`); gr.addColorStop(0.7, `rgba(206,160,100,${f.a * 0.35})`); gr.addColorStop(0.86, `rgba(176,120,70,${f.a * 0.6})`); gr.addColorStop(1, 'rgba(220,180,120,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(f.x, f.y, f.r, 0, 6.283); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}
function tri(g, x, y, r) { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.87, y + r * 0.5); g.lineTo(x - r * 0.87, y + r * 0.5); g.closePath(); g.stroke(); }
function isDouble(a, d) { return d >= 1.9 && a > 40000; }
function riverW(a, d) { const base = 0.15 + 0.21 * Math.log2(Math.max(1, a / 90)) + (a > 40000 && d >= 1.9 ? 1.0 : 0); return base * (0.55 + 0.45 * Math.min(5, Math.pow(d, a > 20000 ? 0.62 : 0.45))) * (DPR > 1 ? 1.1 : 0.85); }

const SP_BUF = new Float32Array(64);
// tapered brush stroke: start (thick, on the upper contour) -> curved fall line -> fine point
function strokePoly(path, data, p0, n, w, ink, px) {
  const x0 = data[p0], y0 = data[p0 + 1];
  const xe = data[p0 + (n - 1) * 2], ye = data[p0 + (n - 1) * 2 + 1];
  const xm = n > 2 ? data[p0 + 2] : (x0 + xe) / 2, ym = n > 2 ? data[p0 + 3] : (y0 + ye) / 2;
  let tx = xe - x0, ty = ye - y0; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
  const hs = w * 0.5 + px * 0.12, hm = w * (ink === 2 ? 0.42 : 0.3) + px * 0.1;
  // quadratic through the mid point: control = 2*mid - (start+end)/2
  const cx = 2 * xm - (x0 + xe) / 2, cy = 2 * ym - (y0 + ye) / 2;
  path.moveTo(x0 - ty * hs, y0 + tx * hs);
  path.quadraticCurveTo(cx - ty * hm * 2 + ty * hs * 0.5, cy + tx * hm * 2 - tx * hs * 0.5, xe, ye);
  path.quadraticCurveTo(cx + ty * hm * 2 - ty * hs * 0.5, cy - tx * hm * 2 + tx * hs * 0.5, x0 + ty * hs, y0 - tx * hs);
  path.closePath();
}

function drawTrees(g, k, d, u0, v0, x1, y1, px) {
  const sp = 13 / d; // world spacing
  const gx0 = Math.floor(u0 / sp) - 1, gx1 = Math.ceil(x1 / sp) + 1, gy0 = Math.floor(v0 / sp) - 1, gy1 = Math.ceil(y1 / sp) + 1;
  const pine = new Path2D(), round = new Path2D(); const sz = Math.min(5.2, 3.5 + d * 0.2) * px;
  for (let j = gy0; j <= gy1; j++) for (let i = gx0; i <= gx1; i++) {
    const h = hash2(i * 7 + k * 1013, j * 13 + k * 7);
    const x = (i + 0.15 + 0.7 * hash2(i, j + 99)) * sp, y = (j + 0.15 + 0.7 * hash2(i + 55, j)) * sp;
    if (x < S0(0) || y < S0(1)) continue;
    const X = Math.round(x * 2), Y = Math.round(y * 2); if (X < 0 || Y < 0 || X >= W2 || Y >= H2) continue;
    const q = (Y * W2 + X) * 4; const f = Z12[q + 1] / 255; if (f < 0.52 || Z12[q + 3]) continue;
    if (h > 0.25 + (f - 0.52) * 2.2) continue;
    const e = ES[Math.min(H - 1, y | 0) * W + Math.min(W - 1, x | 0)];
    if (e > 1550 || h < 0.08) { pine.moveTo(x - sz * 0.55, y + sz * 0.5); pine.lineTo(x, y - sz * 0.9); pine.lineTo(x + sz * 0.55, y + sz * 0.5); pine.moveTo(x, y + sz * 0.5); pine.lineTo(x, y + sz * 0.95); }
    else { round.moveTo(x + sz * 0.45, y - sz * 0.15); round.arc(x, y - sz * 0.15, sz * 0.45, 0, 6.283); round.moveTo(x, y + sz * 0.3); round.lineTo(x, y + sz * 0.85); }
  }
  const tuft = new Path2D();
  if (k >= 2) {
    const sp2 = 15 / d, ts = 2.2 * px;
    const hx0 = Math.floor(u0 / sp2) - 1, hx1 = Math.ceil(x1 / sp2) + 1, hy0 = Math.floor(v0 / sp2) - 1, hy1 = Math.ceil(y1 / sp2) + 1;
    for (let j = hy0; j <= hy1; j++) for (let i = hx0; i <= hx1; i++) {
      if (hash2(i * 3 + 17, j * 5 + k) > 0.33) continue;
      const x = (i + 0.2 + 0.6 * hash2(i + 7, j)) * sp2, y = (j + 0.2 + 0.6 * hash2(i, j + 7)) * sp2;
      const X = Math.round(x * 2), Y = Math.round(y * 2); if (X < 0 || Y < 0 || X >= W2 || Y >= H2) continue;
      const q = (Y * W2 + X) * 4; if (!Z12[q] || Z12[q + 1] > 90 || Z12[q + 2] > 90 || Z12[q + 3]) continue;
      tuft.moveTo(x - ts, y); tuft.lineTo(x - ts * 1.4, y - ts * 1.1); tuft.moveTo(x, y); tuft.lineTo(x, y - ts * 1.5); tuft.moveTo(x + ts, y); tuft.lineTo(x + ts * 1.4, y - ts * 1.1);
    }
  }
  g.save(); g.translate(REG_G[0] * px, REG_G[1] * px);
  g.strokeStyle = 'rgba(110,146,80,0.55)'; g.lineWidth = 0.8 * px; g.stroke(tuft);
  g.strokeStyle = 'rgba(48,100,58,0.9)'; g.lineWidth = 1.0 * px; g.stroke(pine); g.stroke(round);
  g.restore();
}
function S0() { return -1e9; }

// ---------------- frame ----------------
let scheduled = false, firstReady = false;
function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(frame); } }
function visibleTiles(k) {
  const d = 2 ** k, tw = TILE / d;
  const wx0 = view.cx - cw / 2 / view.s, wx1 = view.cx + cw / 2 / view.s, wy0 = view.cy - ch / 2 / view.s, wy1 = view.cy + ch / 2 / view.s;
  const list = [];
  for (let ty = Math.floor(wy0 / tw); ty <= Math.floor(wy1 / tw); ty++) for (let tx = Math.floor(wx0 / tw); tx <= Math.floor(wx1 / tw); tx++) list.push([tx, ty]);
  return list;
}
function drawTileSet(k, onlyCached) {
  const d = 2 ** k, tw = TILE / d; let missing = 0;
  for (const [tx, ty] of visibleTiles(k)) {
    const t = tiles.get(tileKey(k, tx, ty));
    if (!t || (t.stale && !onlyCached)) { missing++; if (!t) continue; }
    t.used = frameTick;
    const sx = w2sx(tx * tw) * DPR, sy = w2sy(ty * tw) * DPR, sz = tw * view.s * DPR;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.ceil(sx + sz), y1 = Math.ceil(sy + sz);
    ctx.drawImage(t.canvas, x0, y0, x1 - x0, y1 - y0);
  }
  return missing;
}
function frame() {
  scheduled = false; frameTick++;
  const k = lodFor(view.s);
  requestHachures(k);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#5c4430'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  // fallbacks: coarser cached levels first
  for (let kk = Math.max(KMIN, k - 3); kk < k; kk++) drawTileSet(kk, true);
  for (let kk = Math.min(KMAX, k + 1); kk > k; kk--) if (kk <= k + 1) drawTileSet(kk, true);
  const missing = drawTileSet(k, false);
  let rendered = 0;
  if (missing && contours.length) {
    const t0 = performance.now();
    const vis = visibleTiles(k).filter(([tx, ty]) => { const t = tiles.get(tileKey(k, tx, ty)); return !t || t.stale; });
    const cx = view.cx, cy = view.cy, tw = TILE / 2 ** k;
    vis.sort((a, b) => Math.hypot((a[0] + 0.5) * tw - cx, (a[1] + 0.5) * tw - cy) - Math.hypot((b[0] + 0.5) * tw - cx, (b[1] + 0.5) * tw - cy));
    for (const [tx, ty] of vis) { const tw2 = TILE / 2 ** k; if (!hachSets(k, tx * tw2 - 32, ty * tw2 - 32, (tx + 1) * tw2 + 32, (ty + 1) * tw2 + 32)) continue; renderTile(k, tx, ty); rendered++; if (performance.now() - t0 > (interacting ? 10 : 30)) break; }
    drawTileSet(k, false);
  }
  drawFolds();
  drawLabels(k);
  const still = missing - rendered;
  if (still > 0 || !contours.length) schedule();
  else if (!firstReady) { firstReady = true; requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }); }
  if (anim) schedule();
}

// ---------------- fold creases (4 x 3), on top of everything printed ----------------
function drawFolds() {
  const S = layout.sheet; const fw = (S.x1 - S.x0) / 4, fh = (S.y1 - S.y0) / 3;
  ctx.save(); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const wpx = Math.min(26, Math.max(5, 9 * view.s));
  const yA = w2sy(S.y0), yB = w2sy(S.y1), xA = w2sx(S.x0), xB = w2sx(S.x1);
  for (let i = 1; i < 4; i++) {
    const x = w2sx(S.x0 + fw * i); if (x < -40 || x > cw + 40) continue;
    const valley = i % 2 === 1;
    const gr = ctx.createLinearGradient(x - wpx, 0, x + wpx, 0);
    gr.addColorStop(0, 'rgba(90,60,30,0)'); gr.addColorStop(0.42, valley ? 'rgba(90,60,30,0.10)' : 'rgba(255,250,235,0.18)'); gr.addColorStop(0.5, valley ? 'rgba(70,46,24,0.22)' : 'rgba(255,252,240,0.45)'); gr.addColorStop(0.56, valley ? 'rgba(255,250,235,0.25)' : 'rgba(90,60,30,0.14)'); gr.addColorStop(1, 'rgba(90,60,30,0)');
    ctx.fillStyle = gr; ctx.fillRect(x - wpx, yA, wpx * 2, yB - yA);
  }
  for (let j = 1; j < 3; j++) {
    const y = w2sy(S.y0 + fh * j); if (y < -40 || y > ch + 40) continue;
    const valley = j % 2 === 0;
    const gr = ctx.createLinearGradient(0, y - wpx, 0, y + wpx);
    gr.addColorStop(0, 'rgba(90,60,30,0)'); gr.addColorStop(0.42, valley ? 'rgba(90,60,30,0.10)' : 'rgba(255,250,235,0.16)'); gr.addColorStop(0.5, valley ? 'rgba(70,46,24,0.2)' : 'rgba(255,252,240,0.42)'); gr.addColorStop(0.57, valley ? 'rgba(255,250,235,0.22)' : 'rgba(90,60,30,0.13)'); gr.addColorStop(1, 'rgba(90,60,30,0)');
    ctx.fillStyle = gr; ctx.fillRect(xA, y - wpx, xB - xA, wpx * 2);
  }
  // worn intersections: ink rubbed away, paper fibres showing
  for (let i = 1; i < 4; i++) for (let j = 1; j < 3; j++) {
    const x = w2sx(S.x0 + fw * i), y = w2sy(S.y0 + fh * j); if (x < -60 || x > cw + 60 || y < -60 || y > ch + 60) continue;
    const r = Math.min(70, 16 * view.s + 6);
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(250,244,226,0.55)'); gr.addColorStop(0.3, 'rgba(248,240,218,0.28)'); gr.addColorStop(1, 'rgba(248,240,218,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  }
  // sheet shadow on the table
  ctx.restore();
}

// ---------------- lettering ----------------
const placed = [];
function collide(x0, y0, x1, y1) { for (const b of placed) if (x1 > b[0] && x0 < b[2] && y1 > b[1] && y0 < b[3]) return true; return false; }
function spaced(t, n) { return t.split('').join(' '.repeat(n)); }
let hitList = [], selected = null;
function drawLabels(k) {
  placed.length = 0; hitList = [];
  ctx.save(); ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const s = view.s;
  const halo = (txt, x, y, col, hw = 3) => { ctx.strokeStyle = 'rgba(244,236,212,0.82)'; ctx.lineWidth = hw; ctx.strokeText(txt, x, y); ctx.fillStyle = col; ctx.fillText(txt, x, y); };
  // reserve the cartouche/legend areas so names never print over them
  for (const r of layout.reserved) placed.push([w2sx(r[0]), w2sy(r[1]), w2sx(r[2]), w2sy(r[3])]);
  // villages (priority order)
  const placeVillages = (list) => { for (const v of list) {
    const show = v.pr >= 3 || (v.pr === 2 && s > 0.42) || (v.pr === 1 && s > 2.0);
    if (!show) continue;
    const x = w2sx(v.x), y = w2sy(v.y); if (x < -80 || x > cw + 80 || y < -30 || y > ch + 30) continue;
    hitList.push({ v, x, y });
    let txt, font, col = 'rgb(28,24,22)';
    if (v.pr >= 4) { font = `600 ${Math.round(14 + Math.min(5, s * 1.2))}px ${SERIF}`; txt = spaced(v.name.toUpperCase(), 1); }
    else if (v.pr === 3) { font = `600 ${Math.round(10.5 + Math.min(3, s * 0.8))}px ${SERIF}`; txt = v.name.toUpperCase(); }
    else if (v.pr === 2) { font = `500 ${Math.round(10 + Math.min(3, s * 0.9))}px ${SERIF}`; txt = v.name; }
    else { font = `italic 400 ${Math.round(10.5 + Math.min(1.5, s * 0.2))}px ${SERIF}`; txt = v.name; col = 'rgb(48,40,36)'; }
    ctx.font = font; const tw = ctx.measureText(txt).width, th = parseInt(font.match(/(\d+)px/)[1], 10);
    const off = 4 + Math.min(8, s * 1.2);
    const cands = [[x + off, y - 1, 'left'], [x - off, y - 1, 'right'], [x, y - th * 0.95 - 1, 'center'], [x, y + th * 0.95, 'center'], [x + off * 0.7, y - th * 0.8, 'left'], [x - off * 0.7, y + th * 0.8, 'right']];
    for (const [lx, ly, al] of cands) {
      const bx0 = al === 'left' ? lx : al === 'right' ? lx - tw : lx - tw / 2; const box = [bx0 - 2, ly - th / 2 - 1, bx0 + tw + 2, ly + th / 2 + 1];
      if (collide(...box)) continue;
      ctx.textAlign = al; halo(txt, lx, ly, col, v.pr >= 3 ? 3.5 : 3); placed.push(box); break;
    }
  } };
  // peaks: name + altitude
  const placePeaks = (list) => { for (const p of list) {
    if (p.pr > 1 && s < 0.55) continue; if (p.pr > 2 && s < 1) continue;
    const x = w2sx(p.x), y = w2sy(p.y); if (x < -60 || x > cw + 60 || y < -30 || y > ch + 30) continue;
    ctx.font = `italic 600 ${Math.round(11 + Math.min(2, s * 0.4))}px ${SERIF}`; const t1 = p.name; const w1 = ctx.measureText(t1).width;
    ctx.font = `500 ${Math.round(10 + Math.min(1.5, s * 0.3))}px ${SERIF}`; const t2 = String(p.alt); const w2 = ctx.measureText(t2).width;
    for (const [dx, al] of [[6, 'left'], [-6, 'right']]) {
      const ww = Math.max(w1, w2); const bx0 = al === 'left' ? x + dx : x + dx - ww; const box = [bx0 - 2, y - 15, bx0 + ww + 2, y + 13];
      if (collide(...box)) continue;
      ctx.textAlign = al;
      ctx.font = `italic 600 ${Math.round(11 + Math.min(2, s * 0.4))}px ${SERIF}`; halo(t1, x + dx, y - 6, 'rgb(74,48,34)');
      ctx.font = `500 ${Math.round(10 + Math.min(1.5, s * 0.3))}px ${SERIF}`; halo(t2, x + dx, y + 7, 'rgb(74,48,34)');
      placed.push(box); break;
    }
  } };
  const vs = villages.slice().sort((a, b) => b.pr - a.pr || (a.kind === 'village' ? -1 : 1));
  placeVillages(vs.filter((v) => v.pr >= 3));
  placePeaks(peaks.filter((p) => p.pr === 1));
  // massif names: spaced capitals along a gentle curve
  for (const m of layout.massifs) {
    if (m.minS && s < m.minS) continue; if (m.maxS && s > m.maxS) continue;
    curvedText(m.text, m.pts, `500 ${Math.round(m.size + Math.min(6, s * 2))}px ${SERIF}`, 'rgba(98,66,44,0.9)', 0.42 + Math.min(0.3, s * 0.08));
  }
  // water names
  for (const wn of layout.waters) {
    if (wn.minS && s < wn.minS) continue;
    if (wn.pts.length > 2) curvedText(wn.text, wn.pts, `italic 500 ${Math.round(wn.size + Math.min(3, s * 0.8))}px ${SERIF}`, 'rgb(36,92,150)', 0.06);
    else { const x = w2sx(wn.pts[0][0]), y = w2sy(wn.pts[0][1]); ctx.font = `italic 500 ${Math.round(wn.size + Math.min(3, s * 0.8))}px ${SERIF}`; ctx.textAlign = 'center'; const tw = ctx.measureText(wn.text).width; const box = [x - tw / 2 - 2, y - 8, x + tw / 2 + 2, y + 8]; if (x > -100 && x < cw + 100 && !collide(...box)) { halo(wn.text, x, y, 'rgb(36,92,150)', 3); placed.push(box); } }
  }
  placeVillages(vs.filter((v) => v.pr < 3));
  placePeaks(peaks.filter((p) => p.pr > 1));
  if (s > 1.6) {
    ctx.font = `500 ${Math.round(9.5 + Math.min(1.5, s * 0.2))}px ${SERIF}`; ctx.textAlign = 'left';
    for (const p of spots) { const x = w2sx(p.x), y = w2sy(p.y); if (x < 0 || x > cw || y < 0 || y > ch) continue; const t = String(p.alt); const tw = ctx.measureText(t).width; const box = [x + 3, y - 6, x + 5 + tw, y + 6]; if (collide(...box)) continue; halo(t, x + 4, y, 'rgb(84,58,40)', 2.5); placed.push(box); }
  }
  if (selected) { // red pencil ring around the chosen village
    const x = w2sx(selected.x), y = w2sy(selected.y); const r = 9 + Math.min(14, s * 2.5) + (selected.pr >= 4 ? 6 : 0);
    ctx.strokeStyle = 'rgba(190,52,36,0.85)'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.ellipse(x, y, r * 1.12, r, -0.2, 0.3, Math.PI * 2 + 0.1); ctx.stroke();
  }
  ctx.restore();
}
function curvedText(text, pts, font, col, spacingEm) {
  // pts: world polyline; text centred along it, collision-checked as a whole
  const sp = pts.map(([x, y]) => [w2sx(x), w2sy(y)]);
  const segL = []; let total = 0; for (let i = 1; i < sp.length; i++) { const l = Math.hypot(sp[i][0] - sp[i - 1][0], sp[i][1] - sp[i - 1][1]); segL.push(l); total += l; }
  ctx.font = font; const size = parseInt(font.match(/(\d+)px/)[1], 10);
  const chars = [...text]; const widths = chars.map((c) => ctx.measureText(c).width + size * spacingEm);
  const tl = widths.reduce((a, b) => a + b, 0) - size * spacingEm; if (tl > total * 2.2) return;
  let at = (total - tl) / 2; const glyphs = [];
  for (let c = 0; c < chars.length; c++) {
    const mid = at + (widths[c] - size * spacingEm) / 2; let m = mid, i = 0; if (m < 0) i = 0; else while (i < segL.length - 1 && m > segL[i]) { m -= segL[i]; i++; }
    const t = m / segL[i]; const x = sp[i][0] + (sp[i + 1][0] - sp[i][0]) * t, y = sp[i][1] + (sp[i + 1][1] - sp[i][1]) * t;
    const a = Math.atan2(sp[i + 1][1] - sp[i][1], sp[i + 1][0] - sp[i][0]); glyphs.push([chars[c], x, y, a]); at += widths[c];
  }
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [, x, y] of glyphs) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < -50 || x0 > cw + 50 || y1 < -50 || y0 > ch + 50) return;
  let boxes = null;
  for (const dy of [0, -size * 1.1, size * 1.1, -size * 2.2, size * 2.2]) {
    const bx = glyphs.map(([c, x, y]) => c === ' ' ? [x, y + dy, x, y + dy] : [x - size * 0.36, y + dy - size * 0.45, x + size * 0.36, y + dy + size * 0.45]);
    if (!bx.some((b) => collide(...b))) { boxes = bx; for (const gl of glyphs) gl[2] += dy; break; }
  }
  if (!boxes) return;
  ctx.textAlign = 'center';
  for (const [c, x, y, a] of glyphs) { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.strokeStyle = 'rgba(244,236,212,0.7)'; ctx.lineWidth = 2.6; ctx.strokeText(c, 0, 0); ctx.fillStyle = col; ctx.fillText(c, 0, 0); ctx.restore(); }
  for (const b of boxes) placed.push(b);
}

// ---------------- interaction ----------------
const ptrs = new Map(); let interacting = false, anim = null, lastMove = null, downInfo = null, lastTap = 0;
function clampView() {
  view.s = Math.max(view.sMin, Math.min(view.sMax, view.s));
  const S = layout.sheet; const mx = cw / 2 / view.s, my = ch / 2 / view.s;
  view.cx = Math.max(S.x0 - mx + 60 / view.s, Math.min(S.x1 + mx - 60 / view.s, view.cx));
  view.cy = Math.max(S.y0 - my + 60 / view.s, Math.min(S.y1 + my - 60 / view.s, view.cy));
}
function zoomAt(f, sx, sy) {
  const wx = view.cx + (sx - cw / 2) / view.s, wy = view.cy + (sy - ch / 2) / view.s;
  view.s = Math.max(view.sMin, Math.min(view.sMax, view.s * f));
  view.cx = wx - (sx - cw / 2) / view.s; view.cy = wy - (sy - ch / 2) / view.s; clampView(); schedule();
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); anim = null; interacting = true;
  if (ptrs.size === 1) downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
  lastMove = { x: e.clientX, y: e.clientY, t: performance.now(), vx: 0, vy: 0 };
});
canvas.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId); const now = { x: e.clientX, y: e.clientY };
  if (ptrs.size === 1) {
    const dx = now.x - prev.x, dy = now.y - prev.y; view.cx -= dx / view.s; view.cy -= dy / view.s; clampView();
    const t = performance.now(), dt = Math.max(1, t - lastMove.t); lastMove = { x: now.x, y: now.y, t, vx: 0.8 * dx / dt + 0.2 * lastMove.vx, vy: 0.8 * dy / dt + 0.2 * lastMove.vy };
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.entries()]; const other = a[0] === e.pointerId ? b[1] : a[1];
    const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(now.x - other.x, now.y - other.y);
    const mx0 = (prev.x + other.x) / 2, my0 = (prev.y + other.y) / 2, mx1 = (now.x + other.x) / 2, my1 = (now.y + other.y) / 2;
    view.cx -= (mx1 - mx0) / view.s; view.cy -= (my1 - my0) / view.s;
    if (d0 > 10) zoomAt(d1 / d0, mx1, my1);
  }
  if (downInfo && Math.hypot(now.x - downInfo.x, now.y - downInfo.y) > 7) downInfo.moved = true;
  ptrs.set(e.pointerId, now); schedule();
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
  if (ptrs.size === 0) {
    interacting = false;
    if (downInfo && !downInfo.moved && performance.now() - downInfo.t < 400) {
      const t = performance.now();
      if (t - lastTap < 300) { hideCard(); animateZoom(2, e.clientX, e.clientY); lastTap = 0; } else { lastTap = t; onTap(e.clientX, e.clientY); }
    } else if (lastMove && !reduceMotion && performance.now() - lastMove.t < 80) {
      let vx = lastMove.vx, vy = lastMove.vy; let tp = performance.now();
      anim = () => { const t = performance.now(), dt = t - tp; tp = t; view.cx -= vx * dt / view.s; view.cy -= vy * dt / view.s; clampView(); const f = Math.exp(-dt / 260); vx *= f; vy *= f; if (Math.hypot(vx, vy) < 0.02) anim = null; };
      tick();
    }
    downInfo = null; schedule();
  }
}
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); hideCard(); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX, e.clientY); }, { passive: false });
function tick() { if (!anim) return; anim(); schedule(); requestAnimationFrame(tick); }
function animateZoom(f, sx, sy) {
  if (reduceMotion) { zoomAt(f, sx, sy); return; }
  const t0 = performance.now(), s0 = view.s; let last = 1;
  anim = () => { const t = Math.min(1, (performance.now() - t0) / 320); const e = 1 - (1 - t) ** 3; const target = Math.pow(f, e); zoomAt(target / last, sx, sy); last = target; if (t >= 1) anim = null; };
  tick();
}
addEventListener('resize', () => { resize(); clampView(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

function onTap(x, y) {
  let best = null, bd = 22;
  for (const h of hitList) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h.v; } }
  if (!best) { hideCard(); return; }
  selected = best; schedule();
  const first = (best.desc || '').split(/(?<=\.)\s/)[0];
  card.innerHTML = `<b>${best.name}</b><span class="alt">${best.alt ? best.alt + ' m' : ''}${best.muni && best.muni !== best.name ? ' · ' + best.muni : ''}</span><p>${first}</p>`;
  card.hidden = false; card.classList.remove('show'); void card.offsetWidth; card.classList.add('show');
}
function hideCard() { card.classList.remove('show'); card.hidden = true; if (selected) { selected = null; schedule(); } }

window.__alpina = { view, schedule, clampView, tiles, hstats, tstats, get rivers() { return rivers; } };
init().catch((e) => { console.error(e); document.body.dataset.err = String(e); });

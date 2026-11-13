// En globus — offline preprocessing.
// Run from the repo root:  node scripts/propostes/globus/build.mjs [debugDir]
// Writes public/propostes/globus/data/{terrain,mask,cover,water,mini}.webp
//
//  terrain.webp  1792×1536 RGB lossless, z11 px grid of tiles x 1031..1037, y 754..759
//                R,G = round(h) (h metres, filled + extended outside), B = sun light (0 shadow…255 lit)
//  mask.webp     1792×1536 grey lossless, 255 inside the territory, falling 2/px outside
//  cover.webp    2560×2048 RGB (z12 px grid of tiles x 2064..2073, y 1510..1517)
//                R forest, G fields (hay/wheat), B rock/scree
//  water.webp    2560×2048 grey: rivers + lakes
//  mini.webp     320×256 painted minimap of the territory (cover grid)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'fs';

const OUT = 'public/propostes/globus/data';
const DBG = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });

const TX0 = 1031, TY0 = 754, W = 1792, H = 1536; // domain (z11)
const CX0 = 1032 * 2, CY0 = 755 * 2, CW = 2560, CH = 2048; // cover (z12)
const PX_M = 56.37; // metres per z11 px here
const EXAG = 1.6;

const log = (...a) => console.log(`[${(performance.now() / 1000).toFixed(1)}s]`, ...a);

async function tileData(path) {
  if (!fs.existsSync(path)) return null;
  const img = await loadImage(path);
  const c = createCanvas(256, 256), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, 256, 256).data;
}

// ---------------------------------------------------------------- DEM
const dem = new Float32Array(W * H);
const inset = new Uint8Array(W * H);
for (let ty = 0; ty < 6; ty++) for (let tx = 0; tx < 7; tx++) {
  const d = await tileData(`public/tiles/v2/dem/11/${TX0 + tx}/${TY0 + ty}.webp`);
  const s = await tileData(`public/tiles/v2/inset/11/${TX0 + tx}/${TY0 + ty}.webp`);
  if (!d) continue;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4, o = (ty * 256 + y) * W + tx * 256 + x;
    const m = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
    dem[o] = m > 1 ? m : 0;
    if (s) { const mi = s[i] * 256 + s[i + 1] + s[i + 2] / 256 - 32768; inset[o] = mi > 1 ? 1 : 0; }
  }
}
log('dem loaded');

// distance (px) outside the inset mask: two-pass chamfer
function chamfer(inside) {
  const D = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) D[i] = inside[i] ? 0 : 1e9;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let v = D[i];
    if (x > 0) v = Math.min(v, D[i - 1] + a);
    if (y > 0) { v = Math.min(v, D[i - W] + a); if (x > 0) v = Math.min(v, D[i - W - 1] + b); if (x < W - 1) v = Math.min(v, D[i - W + 1] + b); }
    D[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; let v = D[i];
    if (x < W - 1) v = Math.min(v, D[i + 1] + a);
    if (y < H - 1) { v = Math.min(v, D[i + W] + a); if (x < W - 1) v = Math.min(v, D[i + W + 1] + b); if (x > 0) v = Math.min(v, D[i + W - 1] + b); }
    D[i] = v;
  }
  return D;
}
const dist = chamfer(inset);
log('distance field');

// ---------------------------------------------------------------- fill outside (push-pull) + invented ranges
function pushPull(val, known, w, h) {
  if (w <= 2 || h <= 2) {
    let s = 0, n = 0; for (let i = 0; i < w * h; i++) if (known[i]) { s += val[i]; n++; }
    const m = n ? s / n : 1500; const r = new Float32Array(w * h); for (let i = 0; i < w * h; i++) r[i] = known[i] ? val[i] : m; return r;
  }
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(h / 2);
  const v2 = new Float32Array(w2 * h2), k2 = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    let s = 0, n = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const xx = 2 * x + dx, yy = 2 * y + dy; if (xx >= w || yy >= h) continue;
      const i = yy * w + xx; if (known[i]) { s += val[i]; n++; }
    }
    if (n) { v2[y * w2 + x] = s / n; k2[y * w2 + x] = 1; }
  }
  const c = pushPull(v2, k2, w2, h2);
  const r = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (known[i]) { r[i] = val[i]; continue; }
    // bilinear from coarse
    const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1);
    const ax = fx - x0, ay = fy - y0;
    r[i] = (c[y0 * w2 + x0] * (1 - ax) + c[y0 * w2 + x1] * ax) * (1 - ay) + (c[y1 * w2 + x0] * (1 - ax) + c[y1 * w2 + x1] * ax) * ay;
  }
  return r;
}
const known = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) known[i] = dem[i] > 850 ? 1 : 0;
let height = pushPull(dem, known, W, H);
// relax unknowns a little
for (let it = 0; it < 60; it++) {
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x; if (known[i]) continue;
    height[i] = (height[i - 1] + height[i + 1] + height[i - W] + height[i + W]) * 0.25;
  }
}
// hash noise
function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function ridged(x, y) {
  let s = 0, amp = 0.55, f = 1;
  for (let o = 0; o < 5; o++) { const n = 1 - Math.abs(vnoise(x * f, y * f) * 2 - 1); s += n * n * amp; amp *= 0.5; f *= 2.03; }
  return s;
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
let mtnF = new Float32Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (known[i]) continue;
  const d = dist[i];
  // two rotated ridged layers, smoothed: soft invented ranges beyond the border
  const u = x * 0.8 + y * 0.6, v = -x * 0.6 + y * 0.8;
  const r = 0.5 * ridged(u / 60, v / 95) + 0.5 * ridged(x / 85 + 9.1, y / 50 + 3.3);
  mtnF[i] = (r - 0.33) * 1250 * (0.25 + 0.75 * ss(1150, 1900, height[i])) * ss(4, 40, d) * (1 - ss(160, 330, d));
}
mtnF = blur(blur(mtnF, 4, W, H), 4, W, H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (known[i]) continue;
  const d = dist[i];
  let h = height[i] + mtnF[i];
  h = h + (1350 - h) * ss(150, 420, d); // sink into the haze sea far away
  height[i] = Math.max(900, h);
}
log('filled');

// ---------------------------------------------------------------- sun shadows (exaggerated heights)
const SUN_AZ = 118 * Math.PI / 180, SUN_EL = 15 * Math.PI / 180; // azimuth from north, clockwise
const sdx = Math.sin(SUN_AZ), sdy = -Math.cos(SUN_AZ); // px direction toward sun (y down = south)
const tanEl = Math.tan(SUN_EL);
const light = new Uint8Array(W * H);
function hAt(x, y) {
  if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 0;
  const x0 = x | 0, y0 = y | 0, ax = x - x0, ay = y - y0, i = y0 * W + x0;
  return (height[i] * (1 - ax) + height[i + 1] * ax) * (1 - ay) + (height[i + W] * (1 - ax) + height[i + W + 1] * ax) * ay;
}
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const h0 = height[y * W + x] * EXAG + 4;
  let maxd = -1e9, t = 1, step = 1;
  while (t < 420) {
    const hh = hAt(x + sdx * t, y + sdy * t) * EXAG;
    const ray = h0 + t * PX_M * tanEl;
    const ang = (hh - ray) / (t * PX_M); // ~tan of extra angle
    if (ang > maxd) maxd = ang;
    t += step; step = Math.min(6, step * 1.06);
  }
  // penumbra: ~1.5° soft edge
  const s = ss(-0.03, 0.02, maxd);
  light[y * W + x] = Math.round((1 - s) * 255);
}
log('shadows');

// ---------------------------------------------------------------- write terrain + mask
{
  const buf = Buffer.alloc(W * H * 3), mb = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) {
    const v = Math.max(0, Math.min(65535, Math.round(height[i])));
    buf[i * 3] = v >> 8; buf[i * 3 + 1] = v & 255; buf[i * 3 + 2] = light[i];
    mb[i] = Math.max(0, Math.min(255, Math.round(255 - dist[i] * 2)));
  }
  await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/terrain.webp`);
  await sharp(mb, { raw: { width: W, height: H, channels: 1 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/mask.webp`);
  if (DBG) {
    const sb = Buffer.alloc(W * H); for (let i = 0; i < W * H; i++) sb[i] = light[i];
    await sharp(sb, { raw: { width: W, height: H, channels: 1 } }).resize(896).png().toFile(`${DBG}/shadow.png`);
    const hb = Buffer.alloc(W * H); for (let i = 0; i < W * H; i++) hb[i] = Math.max(0, Math.min(255, (height[i] - 800) / 2300 * 255));
    await sharp(hb, { raw: { width: W, height: H, channels: 1 } }).resize(896).png().toFile(`${DBG}/height.png`);
  }
}
log('terrain written');

// ---------------------------------------------------------------- orthophoto mosaic (cover grid)
const ortho = new Uint8ClampedArray(CW * CH * 4);
for (let ty = 0; ty < 8; ty++) for (let tx = 0; tx < 10; tx++) {
  const d = await tileData(`public/tiles/v2/imagery/12/${CX0 + tx}/${CY0 + ty}.webp`);
  if (!d) continue;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4, o = ((ty * 256 + y) * CW + tx * 256 + x) * 4;
    ortho[o] = d[i]; ortho[o + 1] = d[i + 1]; ortho[o + 2] = d[i + 2]; ortho[o + 3] = d[i + 3];
  }
}
log('ortho loaded');

// cover px -> domain px
const c2d = (cx, cy) => [cx / 2 + 256, cy / 2 + 256];
// heights at cover res
const ch = new Float32Array(CW * CH);
for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) { const [dx, dy] = c2d(x + 0.5, y + 0.5); ch[y * CW + x] = hAt(dx - 0.5, dy - 0.5); }
const slope = new Float32Array(CW * CH); // gradient magnitude (real metres per metre)
for (let y = 1; y < CH - 1; y++) for (let x = 1; x < CW - 1; x++) {
  const i = y * CW + x;
  const gx = (ch[i + 1] - ch[i - 1]) / (2 * PX_M / 2), gy = (ch[i + CW] - ch[i - CW]) / (2 * PX_M / 2);
  slope[i] = Math.hypot(gx, gy);
}

// sector raster (alta = France/IGN, baixa = Spain/ICGC)
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson'));
const toCover = (lng, lat) => {
  const n = 256 * 4096; // z12 world px
  const px = (lng + 180) / 360 * n;
  const s = Math.sin(lat * Math.PI / 180);
  const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [px - CX0 * 256, py - CY0 * 256];
};
const secC = createCanvas(CW, CH), sg = secC.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, CW, CH);
for (const f of muni.features) {
  sg.fillStyle = f.properties.sector === 'baixa' ? '#ff0000' : '#00ff00';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], k) => { const [x, y] = toCover(lng, lat); k ? sg.lineTo(x, y) : sg.moveTo(x, y); });
  sg.fill('evenodd');
}
const secD = sg.getImageData(0, 0, CW, CH).data;
const sector = new Uint8Array(CW * CH); // 0 none, 1 baixa, 2 alta
for (let i = 0; i < CW * CH; i++) sector[i] = secD[i * 4] > 128 ? 1 : secD[i * 4 + 1] > 128 ? 2 : 0;

// per-sector normalisation stats
const feats = new Float32Array(CW * CH * 3); // Ln, exg, red
const stat = { 1: { L: [], e: [], r: [] }, 2: { L: [], e: [], r: [] } };
for (let i = 0; i < CW * CH; i++) {
  if (ortho[i * 4 + 3] < 200 || !sector[i]) continue;
  const r = ortho[i * 4] / 255, g = ortho[i * 4 + 1] / 255, b = ortho[i * 4 + 2] / 255, s = r + g + b + 1e-3;
  const L = 0.3 * r + 0.59 * g + 0.11 * b;
  feats[i * 3] = L; feats[i * 3 + 1] = (2 * g - r - b) / s; feats[i * 3 + 2] = (r - g) / s;
  if ((i % 7) === 0) { const S = stat[sector[i]]; S.L.push(L); S.e.push(feats[i * 3 + 1]); S.r.push(feats[i * 3 + 2]); }
}
const q = (a, p) => a[Math.floor(p * (a.length - 1))];
const qs = {};
for (const k of [1, 2]) {
  for (const key of ['L', 'e', 'r']) stat[k][key].sort((a, b) => a - b);
  qs[k] = {}; for (const key of ['L', 'e', 'r']) qs[k][key] = [0.1, 0.3, 0.5, 0.7, 0.9].map((p) => q(stat[k][key], p));
}
console.log(JSON.stringify(qs));
log('features');

// classify
const forest = new Float32Array(CW * CH), field = new Float32Array(CW * CH), rock = new Float32Array(CW * CH), water = new Float32Array(CW * CH);
for (let i = 0; i < CW * CH; i++) {
  if (ortho[i * 4 + 3] < 200 || !sector[i]) continue;
  const Q = qs[sector[i]];
  const L = (feats[i * 3] - Q.L[2]) / (Q.L[4] - Q.L[0]);
  const e = (feats[i * 3 + 1] - Q.e[2]) / (Q.e[4] - Q.e[0]);
  const r = (feats[i * 3 + 2] - Q.r[2]) / (Q.r[4] - Q.r[0]);
  const h = ch[i], sl = slope[i];
  const rr = ortho[i * 4], gg = ortho[i * 4 + 1], bb = ortho[i * 4 + 2];
  // water: bluish, dark, flat
  if (bb > gg + 4 && bb > rr + 8 && L < 0 && sl < 0.06) { water[i] = 1; continue; }
  // forest: dark
  let f = ss(-0.1, -0.36, L) * (1 - ss(2050, 2350, h));
  // rock: bright, greyish, high or steep
  let k = ss(0.15, 0.55, L) * ss(-0.05, -0.35, e) * Math.max(ss(1750, 2200, h), ss(0.7, 1.2, sl));
  // fields: valley floor, flat, brownish/golden or bright
  let fl = Math.max(ss(0.0, 0.5, r), ss(0.25, 0.6, L) * 0.8) * (1 - ss(1350, 1550, h)) * (1 - ss(0.1, 0.22, sl)) * (1 - f);
  forest[i] = f; rock[i] = k * (1 - f); field[i] = fl * (1 - k);
}
// smooth: box blur (separable)
function blur(a, r, w = CW, h = CH) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
}
const fB = blur(blur(forest, 2), 1), flB = blur(blur(field, 2), 1), rB = blur(blur(rock, 2), 1);
log('classified');

// ---------------------------------------------------------------- rivers: priority-flood + D8 on the inner DEM region (z11 px)
const RW = 1280, RH = 1024; // domain px 256..1536 x, 256..1280 y
const rh = new Float32Array(RW * RH), rin = new Uint8Array(RW * RH);
for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const di = (y + 256) * W + x + 256; rh[y * RW + x] = dem[di]; rin[y * RW + x] = dem[di] > 850 ? 1 : 0; }
// priority flood (binary heap)
const filled = new Float32Array(RW * RH).fill(0), done = new Uint8Array(RW * RH);
const heap = []; const push = (v, i) => { heap.push([v, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
  const i = y * RW + x; if (!rin[i]) continue;
  let edge = false; for (const [dx, dy] of N8) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= RW || yy >= RH || !rin[yy * RW + xx]) { edge = true; break; } }
  if (edge) { filled[i] = rh[i]; done[i] = 1; push(rh[i], i); }
}
const order = [];
while (heap.length) {
  const [v, i] = pop(); order.push(i);
  const x = i % RW, y = (i / RW) | 0;
  for (const [dx, dy] of N8) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= RW || yy >= RH) continue; const j = yy * RW + xx; if (done[j] || !rin[j]) continue; done[j] = 1; filled[j] = Math.max(rh[j], v + 0.01); push(filled[j], j); }
}
const down = new Int32Array(RW * RH).fill(-1);
for (const i of order) {
  const x = i % RW, y = (i / RW) | 0; let best = -1, bd = 0;
  for (const [dx, dy] of N8) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= RW || yy >= RH) continue; const j = yy * RW + xx; if (!rin[j]) continue; const d = (filled[i] - filled[j]) / Math.hypot(dx, dy); if (d > bd) { bd = d; best = j; } }
  down[i] = best;
}
const acc = new Float32Array(RW * RH).fill(1);
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
log('flow accumulation');

// draw rivers at cover res (cover px = (domain px - 256)*2 = river px * 2)
const wc = createCanvas(CW, CH), wg = wc.getContext('2d');
wg.fillStyle = '#000'; wg.fillRect(0, 0, CW, CH);
wg.lineCap = 'round'; wg.strokeStyle = '#fff';
const TH = 700;
const segs = [];
for (let i = 0; i < RW * RH; i++) {
  if (acc[i] < TH || down[i] < 0) continue;
  const j = down[i];
  const w = 0.9 + 0.26 * Math.log2(acc[i] / TH);
  segs.push([w, (i % RW) * 2 + 1, ((i / RW) | 0) * 2 + 1, (j % RW) * 2 + 1, ((j / RW) | 0) * 2 + 1]);
}
segs.sort((a, b) => a[0] - b[0]);
for (const [w, x0, y0, x1, y1] of segs) { wg.lineWidth = Math.min(2.6, w); wg.beginPath(); wg.moveTo(x0, y0); wg.lineTo(x1, y1); wg.stroke(); }
const wd = wg.getImageData(0, 0, CW, CH).data;
for (let i = 0; i < CW * CH; i++) water[i] = Math.max(water[i], wd[i * 4] / 255);
// clean water speckles: require a few neighbours for photo water
const wB = blur(water, 1);
for (let i = 0; i < CW * CH; i++) water[i] = Math.max(wd[i * 4] / 255, wB[i] > 0.45 ? Math.min(1, wB[i] * 1.4) : 0);
log('rivers');

// ---------------------------------------------------------------- write cover + water + minimap
{
  const cb = Buffer.alloc(CW * CH * 3), wb = Buffer.alloc(CW * CH * 3);
  // village grounds (G channel of water.webp): soft blobs matching the runtime village footprints
  const urban = new Float32Array(CW * CH);
  const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features;
  for (const f of places) {
    const pr = f.properties.priority || 1, kind = f.properties.kind;
    const n = pr >= 4 ? 190 : pr === 3 ? 64 : pr === 2 ? 26 : kind === 'neighbourhood' ? 6 : 9;
    const R = 27 * Math.sqrt(n / Math.PI) * 1.25 * 1.2 / (PX_M / 2);
    const [cx, cy] = toCover(...f.geometry.coordinates);
    const [dx, dy] = c2d(cx, cy); if (dist[Math.floor(dy) * W + Math.floor(dx)] > 0) continue;
    for (let y = Math.floor(cy - R - 2); y <= cy + R + 2; y++) for (let x = Math.floor(cx - R - 2); x <= cx + R + 2; x++) {
      if (x < 0 || y < 0 || x >= CW || y >= CH) continue;
      const d = Math.hypot(x - cx, y - cy) / R;
      urban[y * CW + x] = Math.max(urban[y * CW + x], ss(1, 0.5, d));
    }
  }
  for (let i = 0; i < CW * CH; i++) {
    cb[i * 3] = Math.round(Math.min(1, fB[i] * 1.15) * 255);
    cb[i * 3 + 1] = Math.round(Math.min(1, flB[i] * 1.2) * 255);
    cb[i * 3 + 2] = Math.round(Math.min(1, rB[i] * 1.3) * 255);
    wb[i * 3] = Math.round(water[i] * 255); wb[i * 3 + 1] = Math.round(urban[i] * 255);
  }
  await sharp(cb, { raw: { width: CW, height: CH, channels: 3 } }).webp({ quality: 82, effort: 6, smartSubsample: false }).toFile(`${OUT}/cover.webp`);
  await sharp(wb, { raw: { width: CW, height: CH, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/water.webp`);
  if (DBG) {
    await sharp(cb, { raw: { width: CW, height: CH, channels: 3 } }).resize(1280).png().toFile(`${DBG}/cover.png`);
    await sharp(wb, { raw: { width: CW, height: CH, channels: 3 } }).resize(1280).png().toFile(`${DBG}/water.png`);
  }
  // painted minimap: territory region only, 320×256 of the cover grid
  const MW = 320, MH = 256, mb = Buffer.alloc(MW * MH * 4);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const cx = Math.floor((x + 0.5) * CW / MW), cy = Math.floor((y + 0.5) * CH / MH), i = cy * CW + cx;
    const [dx, dy] = c2d(cx, cy); const di = Math.floor(dy) * W + Math.floor(dx);
    const inside = dist[di] < 1;
    const h = ch[i];
    let col = [150, 196, 96];
    const mix = (c, k) => { col = col.map((v, j) => v + (c[j] - v) * k); };
    mix([206, 218, 112], ss(1300, 1000, h) * 0.6);
    mix([196, 180, 98], fB[i] < 0.5 ? flB[i] * 0.8 : 0);
    mix([52, 104, 82], Math.min(1, fB[i] * 1.2));
    mix([172, 162, 172], rB[i]);
    mix([250, 250, 255], ss(2600, 2850, h));
    mix([70, 140, 200], water[i]);
    const lv = light[di] / 255; col = col.map((v, j) => v * (0.72 + 0.28 * lv) + [0, 6, 30][j] * (1 - lv) * 0.6);
    const o = (y * MW + x) * 4;
    mb[o] = col[0]; mb[o + 1] = col[1]; mb[o + 2] = col[2]; mb[o + 3] = inside ? 255 : 0;
  }
  await sharp(mb, { raw: { width: MW, height: MH, channels: 4 } }).webp({ quality: 88, alphaQuality: 90 }).toFile(`${OUT}/mini.webp`);
}
log('done');
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(`${OUT}/${f}`).size);

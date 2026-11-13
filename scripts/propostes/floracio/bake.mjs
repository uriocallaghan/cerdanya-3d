// Floració — offline bake: botanical-plate watercolour base, land-cover map, rivers, places.
// Run from repo root: node scripts/propostes/floracio/bake.mjs
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mosaic, dem, W, H, ROOT, project } from './load.mjs';

const OUT = ROOT + 'propostes/floracio/data/';
fs.mkdirSync(OUT, { recursive: true });
const TMP = process.env.TMPDIR || '/tmp/';
export const CLS = { OUT: 0, WATER: 1, FIELD: 2, MEADOW: 3, FOREST: 4, HEATH: 5, ROCK: 6, SNOW: 7, URBAN: 8 };
// crop window in world (= z11 px of the 1032/755 mosaic)
const CX0 = 232, CY0 = 96, CW = 892, CH = 724;
const S = 2, W2 = W * S, H2 = H * S, N = W2 * H2;

// ---------- small helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function upsample(src, w, h, s) {
  const w2 = w * s, h2 = h * s, out = new Float32Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    const fy = clamp((y + 0.5) / s - 0.5, 0, h - 1.001), y0 = fy | 0, ty = fy - y0;
    for (let x = 0; x < w2; x++) {
      const fx = clamp((x + 0.5) / s - 0.5, 0, w - 1.001), x0 = fx | 0, tx = fx - x0, i = y0 * w + x0;
      out[y * w2 + x] = (src[i] * (1 - tx) + src[i + 1] * tx) * (1 - ty) + (src[i + w] * (1 - tx) + src[i + w + 1] * tx) * ty;
    }
  }
  return out;
}
function blur(a, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { const o = y * w; let s = 0;
    for (let x = -r; x <= r; x++) s += a[o + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = s / n; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[clamp(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out;
}
const blur3 = (a, w, h, r) => blur(blur(blur(a, w, h, r), w, h, r), w, h, r);
// value noise / fbm (deterministic)
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, s) { const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi, u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbm(x, y, s, oct = 4) { let a = 0, f = 1, amp = 0.5, t = 0; for (let o = 0; o < oct; o++) { a += amp * vnoise(x * f, y * f, s + o * 17); t += amp; f *= 2.03; amp *= 0.5; } return a / t; }

// ---------- inputs ----------
const e1 = await dem('dem');
const e = upsample(e1, W, H, S);
// territory mask: rasterise the municipality polygons (no sliver holes)
const mun = JSON.parse(fs.readFileSync(ROOT + 'data/municipalities.geojson'));
function rasterSector(filter) {
  const c = createCanvas(W2, H2), g = c.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 2.5;
  for (const f of mun.features) {
    if (!filter(f)) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    g.beginPath();
    for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], k) => { const [x, y] = project(lng, lat); k ? g.lineTo(x * S, y * S) : g.moveTo(x * S, y * S); });
    g.fill('evenodd'); if (filter.stroke) g.stroke();
  }
  const d = g.getImageData(0, 0, W2, H2).data, m = new Float32Array(N);
  for (let i = 0; i < N; i++) m[i] = d[i * 4] / 255;
  return m;
}
const allF = () => true; allF.stroke = true;
const maskHard = rasterSector(allF);
const icgcM = rasterSector((f) => f.properties.sector === 'baixa');
const im = await mosaic('imagery', 12, 2064, 1510, 10, 8), d = im.data;
const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N);
for (let i = 0; i < N; i++) { R[i] = d[i * 4]; G[i] = d[i * 4 + 1]; B[i] = d[i * 4 + 2]; }
const Rb = blur(R, W2, H2, 1), Gb = blur(G, W2, H2, 1), Bb = blur(B, W2, H2, 1);
const px = (156543.03 / 2 ** 12) * Math.cos((42.45 * Math.PI) / 180);
const slope = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N);
for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) { const i = y * W2 + x;
  const dx = (e[i + 1] - e[i - 1]) / (2 * px), dy = (e[i + W2] - e[i - W2]) / (2 * px);
  slope[i] = Math.atan(Math.hypot(dx, dy)) * 57.3; nx[i] = dx; ny[i] = dy; }

// ---------- classification ----------
const stats = [0, 1].map((side) => { const L = []; for (let i = 0; i < N; i += 7) if (maskHard[i] > 0.9 && (icgcM[i] > 0.5 ? 1 : 0) === side) L.push((Rb[i] + Gb[i] + Bb[i]) / 3); L.sort((a, b) => a - b); return [L[(L.length * 0.03) | 0], L[(L.length * 0.97) | 0]]; });
const cls = new Uint8Array(N), lumN = new Float32Array(N), grn = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (maskHard[i] < 0.5) continue;
  const side = icgcM[i] > 0.5 ? 1 : 0, [lo, hi] = stats[side];
  const r = Rb[i], g = Gb[i], b = Bb[i], raw = (r + g + b) / 3;
  const L = (raw - lo) / (hi - lo);
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) + 1);
  const green = (g - (r + b) / 2) / (raw + 1);
  lumN[i] = L; grn[i] = green;
  const el = e[i], sl = slope[i];
  let c;
  if (raw < 40 && b >= g - 1 && b > r && sl < 9 && el > 1150) c = CLS.WATER;
  else if (L > 0.93 && sat < 0.12 && el > 2300) c = CLS.SNOW;
  else if (L < (side ? 0.36 : 0.33)) c = el > 2350 && sl > 30 ? CLS.ROCK : CLS.FOREST;
  else if (el > 2250 && (L > 0.55 || sl > 32) && sat < 0.25) c = CLS.ROCK;
  else if (el < 1350 && sl < 9 && sat < 0.1 && L > 0.5) c = CLS.URBAN;
  else if (el < 1500 && sl < 12) c = green > (side ? 0.02 : 0.04) ? CLS.MEADOW : CLS.FIELD;
  else if (el > 1850) c = CLS.HEATH;
  else c = green > 0.0 || side === 0 ? CLS.MEADOW : CLS.HEATH;
  cls[i] = c;
}
// water: keep only connected blobs >= 14 px; the Estany de Puigcerdà is stamped by hand
{
  const seen = new Uint8Array(N), stack = [];
  for (let i = 0; i < N; i++) if (cls[i] === CLS.WATER && !seen[i]) {
    const comp = []; stack.push(i); seen[i] = 1;
    while (stack.length) { const j = stack.pop(); comp.push(j); for (const o of [1, -1, W2, -W2]) { const k = j + o; if (cls[k] === CLS.WATER && !seen[k]) { seen[k] = 1; stack.push(k); } } }
    if (comp.length < 14) for (const j of comp) cls[j] = CLS.FOREST;
  }
  const [ex, ey] = project(1.9254, 42.4357);
  for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) { const dx = x / 4.2, dy = y / 3.0; if (dx * dx + dy * dy < 1) cls[Math.round(ey * S + y) * W2 + Math.round(ex * S + x)] = CLS.WATER; }
}
// summer snow: only highest north-facing patches
for (let i = 0; i < N; i++) {
  if (!cls[i] || cls[i] === CLS.WATER) continue;
  const x = i % W2, y = (i / W2) | 0, north = -ny[i] / (Math.hypot(nx[i], ny[i]) + 1e-6);
  const n = fbm(x / 9, y / 9, 7, 3);
  if (e[i] > 2620 + (1 - north) * 140 + n * 120) cls[i] = CLS.SNOW;
  else if (cls[i] === CLS.SNOW && e[i] < 2550) cls[i] = CLS.ROCK;
}
// mode filter to make washes, not pixels
function modeFilter(c, r) {
  const out = new Uint8Array(N), cnt = new Uint16Array(9);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const i = y * W2 + x; if (!c[i]) continue; cnt.fill(0);
    for (let v = -r; v <= r; v++) { const yy = y + v; if (yy < 0 || yy >= H2) continue; for (let u = -r; u <= r; u++) { const xx = x + u; if (xx < 0 || xx >= W2) continue; cnt[c[yy * W2 + xx]]++; } }
    cnt[0] = 0; let best = c[i], bn = cnt[c[i]] + 1; for (let k = 1; k < 9; k++) if (cnt[k] > bn) { bn = cnt[k]; best = k; }
    out[i] = best;
  }
  return out;
}
let cm = modeFilter(cls, 2); cm = modeFilter(cm, 1);
// water must survive the filter
for (let i = 0; i < N; i++) if (cls[i] === CLS.WATER) cm[i] = CLS.WATER;

// ---------- rivers: priority flood + D8 flow accumulation at z11 ----------
const mask1 = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) mask1[y * W + x] = maskHard[(y * 2 + 1) * W2 + x * 2 + 1] > 0.5 ? 1 : 0;
const fill = Float64Array.from(e1), dir = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H);
{
  // binary heap on fill
  const heap = []; const push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (fill[heap[p]] <= fill[i]) break; heap[k] = heap[p]; k = p; } heap[k] = i; };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && fill[heap[c + 1]] < fill[heap[c]]) c++; if (fill[heap[c]] >= fill[last]) break; heap[k] = heap[c]; k = c; } heap[k] = last; } return top; };
  for (let i = 0; i < W * H; i++) if (mask1[i]) { const x = i % W, y = (i / W) | 0; let edge = false;
    for (let v = -1; v <= 1 && !edge; v++) for (let u = -1; u <= 1; u++) { const xx = x + u, yy = y + v; if (xx < 0 || yy < 0 || xx >= W || yy >= H || !mask1[yy * W + xx]) { edge = true; break; } }
    if (edge) { done[i] = 1; push(i); } }
  const order = [];
  while (heap.length) { const i = pop(); order.push(i); const x = i % W, y = (i / W) | 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { if (!u && !v) continue; const xx = x + u, yy = y + v; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx;
      if (!mask1[j] || done[j]) continue; done[j] = 1; if (fill[j] <= fill[i]) fill[j] = fill[i] + 1e-3 * (1 + hash(xx, yy, 3)); dir[j] = i; push(j); } }
  globalThis.__order = order;
}
const order = globalThis.__order, acc = new Float32Array(W * H).fill(1);
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (dir[i] >= 0) acc[dir[i]] += acc[i]; }
// trace polylines
const TH = 320, rivers = [], vis = new Uint8Array(W * H);
const isR = (i) => mask1[i] && acc[i] >= TH;
const ups = new Map(); for (let i = 0; i < W * H; i++) if (isR(i) && dir[i] >= 0) { const j = dir[i]; ups.set(j, (ups.get(j) || 0) + 1); }
const heads = []; for (let i = 0; i < W * H; i++) if (isR(i) && !ups.has(i)) heads.push(i);
heads.sort((a, b) => acc[b] - acc[a]);
// process from the longest sources: sort by downstream max — simpler: trace each head until a visited cell
for (const h of heads) {
  const pts = []; let i = h;
  while (i >= 0 && mask1[i]) { const x = i % W, y = (i / W) | 0; pts.push([x + 0.5, y + 0.5, acc[i]]); if (vis[i]) break; vis[i] = 1; i = dir[i]; }
  if (pts.length > 3) rivers.push(pts);
}
function rdp(p, eps) { if (p.length < 3) return p; let md = 0, mi = 0; const [ax, ay] = p[0], [bx, by] = p[p.length - 1], L = Math.hypot(bx - ax, by - ay) || 1;
  for (let i = 1; i < p.length - 1; i++) { const dd = Math.abs((bx - ax) * (ay - p[i][1]) - (ax - p[i][0]) * (by - ay)) / L; if (dd > md) { md = dd; mi = i; } }
  return md > eps ? rdp(p.slice(0, mi + 1), eps).slice(0, -1).concat(rdp(p.slice(mi), eps)) : [p[0], p[p.length - 1]]; }
function chaikin(p, n) { for (let k = 0; k < n; k++) { const q = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]); } q.push(p[p.length - 1]); p = q; } return p; }
const riverOut = rivers.map((p) => chaikin(rdp(p, 0.7), 2).map(([x, y, a]) => [+(x - CX0).toFixed(1), +(y - CY0).toFixed(1), +Math.sqrt(a).toFixed(1)]));
riverOut.sort((a, b) => b[b.length - 1][2] - a[a.length - 1][2]);
console.log('rivers', riverOut.length, 'max sqrt acc', riverOut[0].at(-1)[2]);
// river raster at z12 for riparian tint + distance
const rc = createCanvas(W2, H2), rg = rc.getContext('2d'); rg.strokeStyle = '#fff'; rg.lineCap = rg.lineJoin = 'round';
for (const p of riverOut) for (let k = 1; k < p.length; k++) { rg.lineWidth = Math.max(1, Math.min(7, p[k][2] / 60)); rg.beginPath(); rg.moveTo((p[k - 1][0] + CX0) * S, (p[k - 1][1] + CY0) * S); rg.lineTo((p[k][0] + CX0) * S, (p[k][1] + CY0) * S); rg.stroke(); }
const riv = new Float32Array(N); { const rd = rg.getImageData(0, 0, W2, H2).data; for (let i = 0; i < N; i++) riv[i] = rd[i * 4] / 255; }
const ripar = blur3(riv, W2, H2, 4);

// ---------- watercolour painting ----------
const col = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const PAL = {
  [CLS.WATER]: [col('#9fcbe0'), col('#86b9d6')],
  [CLS.FIELD]: [col('#f4e8bf'), col('#e9d498')],
  [CLS.MEADOW]: [col('#dcecac'), col('#bfdc8a')],
  [CLS.FOREST]: [col('#bad6b6'), col('#9cc4a4')],
  [CLS.HEATH]: [col('#e4e6b8'), col('#d0d9a0')],
  [CLS.ROCK]: [col('#e3dacb'), col('#cdbfae')],
  [CLS.SNOW]: [col('#fdfcf6'), col('#eef1f2')],
  [CLS.URBAN]: [col('#f0dccb'), col('#e5c7b0')],
};
// per-class pigment fields: colour image then soft-blur for wet-in-wet bleeding
const cr = new Float32Array(N), cg = new Float32Array(N), cb = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const c = cm[i]; if (!c) continue;
  const x = i % W2, y = (i / W2) | 0;
  const [a, b] = PAL[c];
  let t = fbm(x / 34, y / 34, c * 11, 4);
  if (c === CLS.FIELD) t = clamp(0.5 + (0.55 - lumN[i]) * 1.6 + (t - 0.5) * 0.6, 0, 1); // real parcels
  if (c === CLS.MEADOW) t = clamp(0.35 + grn[i] * 4 + (t - 0.5) * 0.8, 0, 1);
  cr[i] = a[0] + (b[0] - a[0]) * t; cg[i] = a[1] + (b[1] - a[1]) * t; cb[i] = a[2] + (b[2] - a[2]) * t;
}
const crb = blur(cr, W2, H2, 1), cgb = blur(cg, W2, H2, 1), cbb = blur(cb, W2, H2, 1);
// same-class neighbourhood fraction → pooled pigment at wash edges
const edgeDark = new Float32Array(N);
for (let c = 1; c < 9; c++) {
  const ind = new Float32Array(N); let any = 0; for (let i = 0; i < N; i++) if (cm[i] === c) { ind[i] = 1; any = 1; }
  if (!any) continue;
  const f = blur(ind, W2, H2, 2);
  for (let i = 0; i < N; i++) if (cm[i] === c) edgeDark[i] = sstep(1, 0.55, f[i]);
}
const maskSoft = blur3(maskHard, W2, H2, 1);
const OSF = 1.5; // output: 3 px per world unit (crisper contours and stipple when zoomed)
const OW = Math.round(CW * S * OSF), OH = Math.round(CH * S * OSF);
const out = new Uint8ClampedArray(OW * OH * 4);
const L = [-0.62, -0.62, 0.48]; // light from NW, fairly high
let bi0 = 0, btx = 0, bty = 0;
const bil = (a) => (a[bi0] * (1 - btx) + a[bi0 + 1] * btx) * (1 - bty) + (a[bi0 + W2] * (1 - btx) + a[bi0 + W2 + 1] * btx) * bty;
for (let y = 0; y < OH; y++) for (let x = 0; x < OW; x++) {
  const fx = x / OSF + CX0 * S, fy = y / OSF + CY0 * S, ix = Math.floor(fx), iy = Math.floor(fy);
  bi0 = iy * W2 + ix; btx = fx - ix; bty = fy - iy;
  const gx = fx, gy = fy, i = bi0, o = (y * OW + x) * 4;
  const MS = bil(maskSoft), CR = bil(crb), CG = bil(cgb), CB = bil(cbb), NX = bil(nx), NY = bil(ny), EE = bil(e), RP = bil(ripar), ED = bil(edgeDark);
  // deckled edge: perturb the mask threshold with noise
  const n1 = fbm(gx / 7, gy / 7, 91, 3);
  const m = sstep(0.42, 0.62, MS + (n1 - 0.5) * 0.35);
  if (m <= 0) continue;
  let r = CR, g = CG, b = CB;
  if (r === 0 && g === 0) { r = 228; g = 230; b = 190; }
  // hillshade (exaggerated a little), violet-blue shadows, warm lights
  const hx = -NX * 2.3, hy = -NY * 2.3, hz = 1, hl = Math.hypot(hx, hy, hz);
  const sh = (hx * L[0] + hy * L[1] + hz * L[2]) / hl / Math.hypot(...L); // ~0..1
  const flat = L[2] / Math.hypot(...L);
  const dsh = sh - flat; // negative = shadow
  if (dsh < 0) { const k = Math.min(1, -dsh * 1.25); r += (146 - r) * k * 0.6; g += (146 - g) * k * 0.6; b += (198 - b) * k * 0.6; }
  else { const k = Math.min(1, dsh * 1.5); r += (255 - r) * k * 0.35; g += (248 - g) * k * 0.35; b += (222 - b) * k * 0.3; }
  // high-altitude paleness (atmosphere)
  const hi = sstep(1700, 2700, EE) * 0.18; r += (236 - r) * hi; g += (240 - g) * hi; b += (244 - b) * hi;
  // riparian ribbon: fresher green along watercourses on the low ground
  const rp = Math.min(1, RP * 2.2) * sstep(1500, 1250, EE) * (cm[i] === CLS.WATER ? 0 : 1);
  r += (170 - r) * rp * 0.5; g += (208 - g) * rp * 0.5; b += (150 - b) * rp * 0.5;
  // pigment density & granulation
  const dens = 0.8 + 0.22 * fbm(gx / 60, gy / 60, 5, 4) + ED * 0.16;
  const gran = (hash(x, y, 9) - 0.5) * (cm[i] === CLS.FOREST || cm[i] === CLS.ROCK ? 0.07 : 0.035);
  const k = dens + gran;
  // density darkens towards the pigment (multiply against paper)
  r = 255 - (255 - r) * k; g = 255 - (255 - g) * k; b = 255 - (255 - b) * k;
  // fine contour engraving (sepia), every 100 m; stronger every 500 m
  const gl = Math.hypot(NX, NY) * px; // m per z12 px
  if (gl > 0.8) { const f = EE / 100, dd = Math.abs(f - Math.round(f)) * 100 / gl, major = Math.round(f) % 5 === 0;
    const a = (1 - sstep(0.35, major ? 1.1 : 0.85, dd)) * (major ? 0.22 : 0.11) * sstep(1150, 1350, EE);
    r += (120 - r) * a; g += (95 - g) * a; b += (70 - b) * a; }
  // pooled rim at the territory edge
  const rim = sstep(0.75, 0.5, MS + (n1 - 0.5) * 0.35) * 0.35;
  r *= 1 - rim * 0.18; g *= 1 - rim * 0.16; b *= 1 - rim * 0.12;
  out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = m * 255;
}
const bc = createCanvas(OW, OH), bg = bc.getContext('2d');
const bid = bg.createImageData(OW, OH); bid.data.set(out); bg.putImageData(bid, 0, 0);
// forest stipple: tiny crowns, lit from NW, drawn as watercolour dabs
{
  let n = 0; bg.save(); bg.scale(OSF, OSF);
  const OH2 = CH * S, OW2 = CW * S;
  for (let y = 4; y < OH2 - 4; y += 5) for (let x = 4; x < OW2 - 4; x += 5) {
    const jx = x + (hash(x, y, 1) - 0.5) * 5, jy = y + (hash(x, y, 2) - 0.5) * 5;
    const gx = Math.round(jx) + CX0 * S, gy = Math.round(jy) + CY0 * S, i = gy * W2 + gx;
    if (cm[i] !== CLS.FOREST || maskSoft[i] < 0.8) continue;
    if (hash(x, y, 4) < 0.42) continue;
    const r = 1.3 + hash(x, y, 5) * 1.1, high = e[i] > 1850;
    bg.fillStyle = high ? 'rgba(84,128,116,0.3)' : 'rgba(84,136,108,0.28)';
    bg.beginPath(); bg.ellipse(jx + 0.5, jy + 0.6, r, r * 0.9, 0, 0, 7); bg.fill();
    bg.fillStyle = 'rgba(206,230,196,0.35)';
    bg.beginPath(); bg.arc(jx - r * 0.35, jy - r * 0.35, r * 0.45, 0, 7); bg.fill();
    n++;
  }
  bg.restore(); console.log('stipples', n);
}
const png = TMP + 'floracio-base.png';
fs.writeFileSync(png, bc.toBuffer('image/png'));
execFileSync('cwebp', ['-quiet', '-q', '82', '-alpha_q', '90', '-m', '6', png, '-o', OUT + 'base.webp']);
if (process.argv[2]) fs.copyFileSync(png, process.argv[2]);

// ---------- land map for species (world res, crop) ----------
{
  const c = createCanvas(CW, CH), g = c.getContext('2d'), id = g.createImageData(CW, CH);
  // distance to river (z11 units) via simple BFS on z11 grid
  const dist = new Float32Array(W * H).fill(1e9), q = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = riv[(y * 2) * W2 + x * 2] + riv[(y * 2 + 1) * W2 + x * 2 + 1]; if (v > 0.6) { dist[y * W + x] = 0; q.push(y * W + x); } }
  for (let h = 0; h < q.length; h++) { const i = q[h], x = i % W, y = (i / W) | 0;
    for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + u, yy = y + v; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; q.push(j); } } }
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const wx = x + CX0, wy = y + CY0, i = wy * W + wx, o = (y * CW + x) * 4;
    const c2 = cm[(wy * 2) * W2 + wx * 2];
    id.data[o] = c2 * 20; id.data[o + 1] = clamp(Math.round((e1[i] - 900) / 8), 0, 255);
    id.data[o + 2] = clamp(Math.round(dist[i] * 4), 0, 255); id.data[o + 3] = 255;
  }
  g.putImageData(id, 0, 0);
  const p2 = TMP + 'floracio-land.png'; fs.writeFileSync(p2, c.toBuffer('image/png'));
  execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', p2, '-o', OUT + 'land.webp']);
}

// ---------- places ----------
const places = JSON.parse(fs.readFileSync(ROOT + 'data/places.geojson')).features.map((f) => {
  const [x, y] = project(...f.geometry.coordinates), p = f.properties;
  const xi = clamp(Math.round(x), 0, W - 1), yi = clamp(Math.round(y), 0, H - 1);
  return { n: p.name, k: p.kind, p: p.priority, a: p.altitude ?? Math.round(e1[yi * W + xi] / 5) * 5, d: p.description, x: +(x - CX0).toFixed(1), y: +(y - CY0).toFixed(1) };
});
fs.writeFileSync(OUT + 'world.json', JSON.stringify({ w: CW, h: CH, scale: S, rivers: riverOut, places }));
console.log('done', fs.statSync(OUT + 'base.webp').size, fs.statSync(OUT + 'land.webp').size, fs.statSync(OUT + 'world.json').size);

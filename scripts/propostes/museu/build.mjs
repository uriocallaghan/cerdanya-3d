// Offline preprocessing for «Maqueta del museu».
// Produces the hand-painted gouache colour of the plaster relief, masks, rivers/roads/lettering,
// the cut outline, houses and flags.  Run from the repo root:
//   node scripts/propostes/museu/build.mjs [debugDir]
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { dem, mosaic, ll2px, W, H, PUB } from './load.mjs';

const DBG = process.argv[2] || null;
const OUT = path.join(PUB, 'propostes/museu/data');
fs.mkdirSync(OUT, { recursive: true });

// ---- crop of the z11 mosaic (pixels) -------------------------------------------------------
const CX0 = 240, CY0 = 112, CW = 872, CH = 696;
const MPP = (156543.03392 / 2048) * Math.cos((42.45 * Math.PI) / 180); // ground metres per z11 px
const SCALE = 25000, EXAG = 2, H0 = 700; // plaster base level (m)
const S2 = 2, S4 = 4; // texture scales
const W2 = CW * S2, H2 = CH * S2, W4 = CW * S4, H4 = CH * S4;
// Sun (toward the sun), world: x east, y up, z north.  Must match the runtime.
const SUN_EL = 24, SUN_AZ = 18; // degrees; azimuth measured from west toward north
const ce = Math.cos((SUN_EL * Math.PI) / 180), se = Math.sin((SUN_EL * Math.PI) / 180);
const SUN = [-ce * Math.cos((SUN_AZ * Math.PI) / 180), se, ce * Math.sin((SUN_AZ * Math.PI) / 180)];

const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
function hash2(x, y) { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
function blur(src, w, h, r, passes = 2) { // box blur float
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x <= r; x++) s += a[o + clamp(x, 0, w - 1)]; for (let x = 0; x < w; x++) { b[o + x] = s / (2 * r + 1); s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[clamp(y, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / (2 * r + 1); s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}
function writeWebp(file, w, h, channels, { lossless = false, q = 90, alpha = false } = {}) {
  const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
  for (let i = 0; i < w * h; i++) { d[i * 4] = channels[0][i]; d[i * 4 + 1] = channels[1][i]; d[i * 4 + 2] = channels[2][i]; d[i * 4 + 3] = alpha ? channels[3][i] : 255; }
  g.putImageData(im, 0, 0);
  const png = file.replace(/\.webp$/, '.tmp.png');
  fs.writeFileSync(png, c.toBuffer('image/png'));
  execFileSync('cwebp', [...(lossless ? ['-lossless', '-z', '6'] : ['-q', String(q), '-m', '6', '-sharp_yuv']), ...(alpha ? ['-exact', '-alpha_q', '90'] : []), png, '-o', file], { stdio: 'ignore' });
  fs.unlinkSync(png);
  if (DBG) fs.writeFileSync(path.join(DBG, path.basename(file).replace('.webp', '.png')), c.toBuffer('image/png'));
  log('wrote', path.basename(file), (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
}

// ---- elevation --------------------------------------------------------------------------------
const demFull = await dem('dem');
const hz = new Float32Array(CW * CH); // crop z11
for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) hz[y * CW + x] = demFull[(y + CY0) * W + x + CX0];
function hAt(x, y) { // bilinear in crop z11 px, clamped
  x = clamp(x, 0, CW - 1.001); y = clamp(y, 0, CH - 1.001);
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * CW + xi;
  return mix(mix(hz[i], hz[i + 1], fx), mix(hz[i + CW], hz[i + CW + 1], fx), fy);
}
log('dem loaded');

// ---- outline: rasterize municipalities at 4x --------------------------------------------------
const muni = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson')));
function rasterPolys(scale, filter) {
  const c = createCanvas(CW * scale, CH * scale), g = c.getContext('2d');
  g.fillStyle = '#fff';
  for (const f of muni.features) {
    if (filter && !filter(f)) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    g.beginPath();
    for (const poly of polys) for (const ring of poly) { ring.forEach(([lng, lat], i) => { const [px, py] = ll2px(lng, lat); const X = (px - CX0) * scale, Y = (py - CY0) * scale; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); }
    g.fill('evenodd');
    g.lineWidth = 1.2; g.strokeStyle = '#fff'; g.stroke(); // seal slivers between neighbours
  }
  const d = g.getImageData(0, 0, CW * scale, CH * scale).data, out = new Float32Array(CW * scale * CH * scale);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}
const cov4 = rasterPolys(4);
const ign2 = rasterPolys(2, (f) => f.properties.source.startsWith('IGN'));
// 2x coverage by box-filtering 4x
const cov2 = new Float32Array(W2 * H2);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { const i = y * 2 * W4 + x * 2; cov2[y * W2 + x] = (cov4[i] + cov4[i + 1] + cov4[i + W4] + cov4[i + W4 + 1]) / 4; }
// fill holes/slivers: close small gaps (dilate+erode via blur threshold)
{ const b = blur(cov2, W2, H2, 2, 1); for (let i = 0; i < cov2.length; i++) if (b[i] > 0.82) cov2[i] = Math.max(cov2[i], 1); }
// keep only the largest connected inside component
function largestComponent(m, w, h, thr = 0.5) {
  const lab = new Int32Array(w * h).fill(-1), sizes = []; const st = new Int32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (m[i] < thr || lab[i] >= 0) continue; const id = sizes.length; let n = 0, sp = 0; st[sp++] = i; lab[i] = id;
    while (sp) { const j = st[--sp]; n++; const x = j % w, y = (j / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; if (m[k] >= thr && lab[k] < 0) { lab[k] = id; st[sp++] = k; } } }
    sizes.push(n);
  }
  const best = sizes.indexOf(Math.max(...sizes));
  for (let i = 0; i < w * h; i++) if (m[i] >= thr && lab[i] !== best) m[i] = 0;
  // fill holes: background components not touching the border
  const bl = new Uint8Array(w * h); let sp = 0;
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) { const i = y * w + x; if (m[i] < thr && !bl[i]) { bl[i] = 1; st[sp++] = i; } }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) { const i = y * w + x; if (m[i] < thr && !bl[i]) { bl[i] = 1; st[sp++] = i; } }
  while (sp) { const j = st[--sp]; const x = j % w, y = (j / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; if (m[k] < thr && !bl[k]) { bl[k] = 1; st[sp++] = k; } } }
  for (let i = 0; i < w * h; i++) if (m[i] < thr && !bl[i]) m[i] = 1;
}
largestComponent(cov2, W2, H2);
// smooth the edge a touch so the cut looks like a clean saw line
const cov2s = blur(cov2, W2, H2, 1, 2);
// signed distance (texels at 2x), positive inside
function edt1d(f, n) { const d = new Float32Array(n), v = new Int32Array(n), z = new Float32Array(n + 1); let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20; for (let q = 1; q < n; q++) { let s; do { const r = v[k]; s = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = 1e20; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const r = v[k]; d[q] = (q - r) * (q - r) + f[r]; } return d; }
function edt(inside, w, h) { const INF = 1e10, g = new Float32Array(w * h); for (let i = 0; i < w * h; i++) g[i] = inside[i] ? 0 : INF; const col = new Float32Array(h); for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) col[y] = g[y * w + x]; const d = edt1d(col, h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; } const row = new Float32Array(w); for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) row[x] = g[y * w + x]; const d = edt1d(row, w); for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(d[x]); } return g; }
const ins = new Uint8Array(W2 * H2), outs = new Uint8Array(W2 * H2);
for (let i = 0; i < W2 * H2; i++) { ins[i] = cov2s[i] >= 0.5; outs[i] = !ins[i]; }
const dOut = edt(ins, W2, H2), dIn = edt(outs, W2, H2);
const sdf = new Float32Array(W2 * H2);
for (let i = 0; i < W2 * H2; i++) sdf[i] = ins[i] ? dIn[i] - 0.5 : -(dOut[i] - 0.5);
log('outline sdf');

// marching squares on sdf (2x) -> rings in z11 crop px
function contour(f, w, h) {
  const segs = new Map(); const key = (x, y) => `${x.toFixed(3)},${y.toFixed(3)}`; const edges = [];
  const lerp = (x0, y0, v0, x1, y1, v1) => { const t = v0 / (v0 - v1); return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]; };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const a = f[y * w + x], b = f[y * w + x + 1], c = f[(y + 1) * w + x + 1], d = f[(y + 1) * w + x];
    const idx = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0);
    if (idx === 0 || idx === 15) continue;
    const T = () => lerp(x, y, a, x + 1, y, b), R = () => lerp(x + 1, y, b, x + 1, y + 1, c), B = () => lerp(x, y + 1, d, x + 1, y + 1, c), L = () => lerp(x, y, a, x, y + 1, d);
    const tbl = { 1: [[L, B]], 2: [[B, R]], 3: [[L, R]], 4: [[R, T]], 5: [[L, T], [R, B]], 6: [[B, T]], 7: [[L, T]], 8: [[T, L]], 9: [[T, B]], 10: [[T, R], [B, L]], 11: [[T, R]], 12: [[R, L]], 13: [[R, B]], 14: [[B, L]] };
    for (const [p, q] of tbl[idx]) edges.push([p(), q()]);
  }
  for (const e of edges) segs.set(key(...e[0]), e);
  const used = new Set(), rings = [];
  for (const e of edges) {
    const k0 = key(...e[0]); if (used.has(k0)) continue;
    const ring = []; let cur = e;
    while (cur && !used.has(key(...cur[0]))) { used.add(key(...cur[0])); ring.push(cur[0]); cur = segs.get(key(...cur[1])); }
    if (ring.length > 30) rings.push(ring);
  }
  return rings;
}
function dp(pts, eps) { if (pts.length < 3) return pts; const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]]; while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1; const [x0, y0] = pts[a], [x1, y1] = pts[b]; const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1; for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - x0) * dy - (pts[i][1] - y0) * dx) / L; if (d > md) { md = d; mi = i; } } if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); } } return pts.filter((_, i) => keep[i]); }
const rings = contour(sdf, W2, H2).map((r) => dp(r, 0.4).map(([x, y]) => [+(x / S2).toFixed(2), +(y / S2).toFixed(2)]));
rings.sort((a, b) => b.length - a.length);
log('outline rings', rings.map((r) => r.length).join(','));

// ---- ortho classification at 2x (z12) -----------------------------------------------------------
const o12 = await mosaic('imagery', 12, 2);
const OW = W * 2;
const lum = new Float32Array(W2 * H2), grn = new Float32Array(W2 * H2), sat = new Float32Array(W2 * H2), red = new Float32Array(W2 * H2);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const j = ((y + CY0 * 2) * OW + x + CX0 * 2) * 4, d = o12.data, i = y * W2 + x;
  const r = d[j], g = d[j + 1], b = d[j + 2];
  lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; grn[i] = g - (r + b) / 2; sat[i] = Math.max(r, g, b) - Math.min(r, g, b); red[i] = r - b;
}
// per-side normalisation
function pct(arr, sel, ps) { const v = []; for (let i = 0; i < arr.length; i += 3) if (sel(i)) v.push(arr[i]); v.sort((a, b) => a - b); return ps.map((p) => v[Math.floor(p * (v.length - 1))]); }
const side = (i) => (ign2[i] > 0.5 ? 1 : 0);
const st = [0, 1].map((s) => pct(lum, (i) => cov2[i] > 0.5 && side(i) === s, [0.08, 0.5, 0.92]));
const stR = [0, 1].map((s) => pct(red, (i) => cov2[i] > 0.5 && side(i) === s, [0.1, 0.5, 0.9]));
log('lum stats', JSON.stringify(st), 'red', JSON.stringify(stR));
const lumN = new Float32Array(W2 * H2), redN = new Float32Array(W2 * H2);
for (let i = 0; i < W2 * H2; i++) { const s = st[side(i)], r = stR[side(i)]; lumN[i] = (lum[i] - s[1]) / (s[2] - s[0]); redN[i] = (red[i] - r[1]) / (r[2] - r[0]); }
// local texture (variance) helps tell forest from smooth dark fields
const lb = blur(lumN, W2, H2, 2, 1), lsq = blur(lumN.map((v) => v * v), W2, H2, 2, 1);
const tex = new Float32Array(W2 * H2); for (let i = 0; i < tex.length; i++) tex[i] = Math.sqrt(Math.max(0, lsq[i] - lb[i] * lb[i]));
const lbb = blur(lumN, W2, H2, 1, 2);

// ---- terrain derivatives at 2x ----------------------------------------------------------------
const h2 = new Float32Array(W2 * H2), slope = new Float32Array(W2 * H2), aspN = new Float32Array(W2 * H2), aspE = new Float32Array(W2 * H2);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) h2[y * W2 + x] = hAt((x + 0.5) / S2 - 0.5, (y + 0.5) / S2 - 0.5);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x, xm = Math.max(0, x - 1), xp = Math.min(W2 - 1, x + 1), ym = Math.max(0, y - 1), yp = Math.min(H2 - 1, y + 1);
  const dx = (h2[y * W2 + xp] - h2[y * W2 + xm]) / ((xp - xm) * MPP / S2), dy = (h2[yp * W2 + x] - h2[ym * W2 + x]) / ((yp - ym) * MPP / S2);
  slope[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
  const L = Math.hypot(dx, dy) || 1; aspN[i] = dy / L; aspE[i] = -dx / L; // facing north if downhill to north (h increases southward => dy>0)
}
const hsm = blur(h2, W2, H2, 6, 2), hsm2 = blur(h2, W2, H2, 2, 1);
const curv = new Float32Array(W2 * H2); for (let i = 0; i < curv.length; i++) curv[i] = hsm2[i] - hsm[i]; // >0 ridge, <0 valley
log('derivatives');

// ---- rivers: priority-flood + D8 on z11 crop -----------------------------------------------------
const N1 = CW * CH, filled = Float32Array.from(hz), done = new Uint8Array(N1);
class Heap { constructor() { this.k = []; this.v = []; } push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; } pop() { const K = this.k, V = this.v, top = V[0], last = K.length - 1, lk = K[last], lv = V[last]; K.pop(); V.pop(); if (last > 0) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= last) break; if (c + 1 < last && K[c + 1] < K[c]) c++; if (K[c] >= lk) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = lk; V[i] = lv; } return top; } topKey() { return this.k[0]; } get size() { return this.k.length; } }
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
{
  const hp = new Heap();
  for (let i = 0; i < N1; i++) { const x = i % CW, y = (i / CW) | 0; if (hz[i] <= 0 || x === 0 || y === 0 || x === CW - 1 || y === CH - 1) { done[i] = 1; if (hz[i] > 0) hp.push(hz[i], i); else { for (const [dx, dy] of D8) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < CW && Y < CH && hz[Y * CW + X] > 0 && !done[Y * CW + X]) { done[Y * CW + X] = 1; hp.push(hz[Y * CW + X], Y * CW + X); } } } } }
  while (hp.size) { const k = hp.topKey(), i = hp.pop(); const x = i % CW, y = (i / CW) | 0; for (const [dx, dy] of D8) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= CW || Y >= CH) continue; const j = Y * CW + X; if (done[j]) continue; done[j] = 1; filled[j] = Math.max(hz[j], k + 0.01); hp.push(filled[j], j); } }
}
const down = new Int32Array(N1).fill(-1);
for (let i = 0; i < N1; i++) { if (hz[i] <= 0) continue; const x = i % CW, y = (i / CW) | 0; let best = -1, bs = 0; for (const [dx, dy] of D8) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= CW || Y >= CH) { continue; } const j = Y * CW + X; const s = (filled[i] - (hz[j] <= 0 ? -1e4 : filled[j])) / Math.hypot(dx, dy); if (s > bs) { bs = s; best = j; } } down[i] = best; }
const order = Array.from({ length: N1 }, (_, i) => i).filter((i) => hz[i] > 0).sort((a, b) => filled[b] - filled[a]);
const acc = new Float32Array(N1).fill(1);
for (const i of order) if (down[i] >= 0) acc[down[i]] += acc[i];
const RIVER_T = 700; // cells (~0.8 km2)
const isR = (i) => i >= 0 && hz[i] > 0 && acc[i] >= RIVER_T;
const upCount = new Int32Array(N1); for (let i = 0; i < N1; i++) if (isR(i) && isR(down[i])) upCount[down[i]]++;
const rivers = []; const seen = new Uint8Array(N1);
for (const i of order) { // sources first (high to low)
  if (!isR(i) || upCount[i] > 0 || seen[i]) continue;
  let j = i; const pts = [];
  while (isR(j)) { pts.push([j % CW + 0.5, ((j / CW) | 0) + 0.5, acc[j]]); if (seen[j]) break; seen[j] = 1; j = down[j]; }
  if (pts.length > 3) rivers.push(pts);
}
function chaikin(p, it = 3) { for (let k = 0; k < it; k++) { const q = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; q.push(a.map((v, j) => v * 0.75 + b[j] * 0.25), a.map((v, j) => v * 0.25 + b[j] * 0.75)); } q.push(p[p.length - 1]); p = q; } return p; }
log('rivers', rivers.length);

// ---- lakes from z13 ortho (4x) -----------------------------------------------------------------
const o13 = await mosaic('imagery', 13, 4);
const water4 = new Float32Array(W4 * H4);
{
  const OW4 = W * 4; const cand = new Float32Array(W4 * H4);
  for (let y = 0; y < H4; y++) for (let x = 0; x < W4; x++) {
    const j = ((y + CY0 * 4) * OW4 + x + CX0 * 4) * 4, d = o13.data; if (d[j + 3] < 200) continue;
    const r = d[j], g = d[j + 1], b = d[j + 2], l = 0.3 * r + 0.59 * g + 0.11 * b;
    const sl = slope[((y >> 1) * W2) + (x >> 1)], el = h2[((y >> 1) * W2) + (x >> 1)];
    if (l < 62 && b >= r - 2 && b >= g - 10 && sl < 9 && el > 1850) cand[y * W4 + x] = 1;
  }
  // keep compact components > 60 px (4x)
  const lab = new Int32Array(W4 * H4).fill(-1), stk = new Int32Array(W4 * H4); let id = 0;
  for (let i = 0; i < W4 * H4; i++) {
    if (!cand[i] || lab[i] >= 0) continue; const comp = []; let sp = 0; stk[sp++] = i; lab[i] = id;
    while (sp) { const j = stk[--sp]; comp.push(j); const x = j % W4, y = (j / W4) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W4 || Y >= H4) continue; const k = Y * W4 + X; if (cand[k] && lab[k] < 0) { lab[k] = id; stk[sp++] = k; } } }
    id++;
    if (comp.length > 110) { // flatness check of elevation inside
      let mn = 1e9, mx = -1e9; for (const j of comp) { const v = h2[(((j / W4) | 0) >> 1) * W2 + ((j % W4) >> 1)]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
      if (mx - mn < 40 + comp.length * 0.002) for (const j of comp) water4[j] = 1;
    }
  }
  // Estany de Puigcerdà (small, by the town): make sure it is there
  const [ex, ey] = ll2px(1.9298, 42.4365); const cx = (ex - CX0) * 4, cy = (ey - CY0) * 4;
  for (let y = -10; y <= 10; y++) for (let x = -14; x <= 14; x++) { const d = (x / 13) ** 2 + (y / 8.5) ** 2 + 0.25 * fbm(x * 0.3, y * 0.3); if (d < 1) water4[Math.round(cy + y) * W4 + Math.round(cx + x)] = 1; }
}
const water4s = blur(water4, W4, H4, 1, 2);
log('lakes');

// ---- villages / places ---------------------------------------------------------------------------
const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'))).features.map((f) => {
  const [px, py] = ll2px(...f.geometry.coordinates); const x = px - CX0, y = py - CY0;
  const p = f.properties; return { name: p.name, kind: p.kind, pr: p.priority, alt: p.altitude ?? Math.round(hAt(x, y) / 5) * 5, desc: p.description || '', x, y };
}).filter((p) => p.x > 1 && p.y > 1 && p.x < CW - 2 && p.y < CH - 2 && sdf[Math.round(p.y * S2) * W2 + Math.round(p.x * S2)] > 0);
log('places', places.length);

// ---- roads: least-cost paths between neighbouring places ----------------------------------------
const roadCost = new Float32Array(N1);
for (let i = 0; i < N1; i++) {
  const x = i % CW, y = (i / CW) | 0; if (hz[i] <= 0 || sdf[Math.min(H2 - 1, y * 2) * W2 + Math.min(W2 - 1, x * 2)] < -2) { roadCost[i] = 1e9; continue; }
  const s = slope[Math.min(H2 - 1, y * 2) * W2 + Math.min(W2 - 1, x * 2)] / 45;
  roadCost[i] = 1 + 45 * s * s + (acc[i] > 2000 ? 6 : 0);
}
function dijkstra(a, b) {
  const dist = new Map(), prev = new Map(), hp = new Heap(); const [tx, ty] = [b % CW, (b / CW) | 0];
  dist.set(a, 0); hp.push(0, a);
  while (hp.size) { const k = hp.topKey(), i = hp.pop(); if (i === b) break; if (k > (dist.get(i) ?? 1e18) + 1e-6 + Math.hypot(i % CW - tx, ((i / CW) | 0) - ty) * 0.9) continue; const x = i % CW, y = (i / CW) | 0; const di = dist.get(i);
    if (di > 900) break;
    for (const [dx, dy] of D8) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= CW || Y >= CH) continue; const j = Y * CW + X; const c = di + Math.hypot(dx, dy) * 0.5 * (roadCost[i] + roadCost[j]); if (c < (dist.get(j) ?? 1e18)) { dist.set(j, c); prev.set(j, i); hp.push(c + Math.hypot(X - tx, Y - ty) * 0.9, j); } } }
  if (!prev.has(b)) return null; const pts = []; let j = b; while (j !== undefined && j !== a) { pts.push([j % CW + 0.5, ((j / CW) | 0) + 0.5]); j = prev.get(j); } pts.push([a % CW + 0.5, ((a / CW) | 0) + 0.5]); return pts;
}
const roads = []; const nodes = places.filter((p) => p.pr >= 1);
{
  const idx = (p) => Math.round(p.y) * CW + Math.round(p.x); const pairs = new Set();
  // MST (Prim) over Euclidean distance among priority>=2 + nearest neighbours for all
  const major = nodes.filter((p) => p.pr >= 2); const inT = new Set([0]); const edges = [];
  while (inT.size < major.length) { let best = null, bd = 1e9; for (const i of inT) for (let j = 0; j < major.length; j++) { if (inT.has(j)) continue; const d = Math.hypot(major[i].x - major[j].x, major[i].y - major[j].y); if (d < bd) { bd = d; best = [i, j]; } } inT.add(best[1]); edges.push([major[best[0]], major[best[1]], 1]); }
  for (const p of nodes) { const nb = nodes.filter((q) => q !== p).map((q) => [q, Math.hypot(q.x - p.x, q.y - p.y)]).sort((a, b) => a[1] - b[1]).slice(0, p.pr >= 2 ? 3 : 2); for (const [q, d] of nb) if (d < 120) edges.push([p, q, p.pr >= 2 && q.pr >= 2 ? 1 : 0]); }
  edges.sort((a, b) => b[2] - a[2]);
  for (const [p, q, major] of edges) { const k = [p.name, q.name].sort().join('|'); if (pairs.has(k)) continue; pairs.add(k); const path = dijkstra(idx(p), idx(q)); if (!path) continue; for (const [x, y] of path) roadCost[Math.floor(y) * CW + Math.floor(x)] *= 0.55; roads.push({ pts: path, major }); }
}
log('roads', roads.length);

// ---- lines texture (4x): R water, G roads, B ink lettering --------------------------------------
GlobalFonts.loadSystemFonts?.();
const cL = createCanvas(W4, H4), gL = cL.getContext('2d');
function strokePath(g, pts, s, wfn) { // variable width as overlapping segments
  for (let i = 0; i < pts.length - 1; i++) { g.beginPath(); g.lineWidth = wfn(pts[i], i / pts.length); g.moveTo(pts[i][0] * s, pts[i][1] * s); g.lineTo(pts[i + 1][0] * s, pts[i + 1][1] * s); g.stroke(); }
}
gL.lineCap = 'round'; gL.lineJoin = 'round';
// water (red)
gL.fillStyle = '#000'; gL.fillRect(0, 0, W4, H4);
const riverPaths = rivers.map((r) => chaikin(r, 3));
gL.strokeStyle = '#f00';
for (const r of riverPaths) strokePath(gL, r, S4, (p) => clamp(0.8 + 0.75 * Math.log10(p[2] / RIVER_T + 1) * 1.6, 0.8, 2.9));
const rimg = gL.getImageData(0, 0, W4, H4).data;
const chR = new Uint8Array(W4 * H4), chG = new Uint8Array(W4 * H4), chB = new Uint8Array(W4 * H4);
for (let i = 0; i < W4 * H4; i++) chR[i] = Math.max(rimg[i * 4], Math.round(clamp(water4s[i]) * 255));
// roads (green)
gL.fillStyle = '#000'; gL.fillRect(0, 0, W4, H4); gL.strokeStyle = '#fff';
for (const r of roads) { const p = chaikin(r.pts, 3); gL.lineWidth = r.major ? 2.1 : 1.35; gL.beginPath(); p.forEach(([x, y], i) => (i ? gL.lineTo(x * S4, y * S4) : gL.moveTo(x * S4, y * S4))); gL.stroke(); }
let gimg = gL.getImageData(0, 0, W4, H4).data; for (let i = 0; i < W4 * H4; i++) chG[i] = gimg[i * 4];
// ink lettering (blue channel): painted names along the relief, old-cartography style
gL.fillStyle = '#000'; gL.fillRect(0, 0, W4, H4); gL.fillStyle = '#fff';
function letterAlong(text, pts, size, font, spacing = 0.35) { // pts in z11 crop px; draws letters on a smoothed path
  const P = chaikin(pts, 4).map(([x, y]) => [x * S4, y * S4]); const seg = []; let tot = 0; for (let i = 0; i < P.length - 1; i++) { const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); seg.push(l); tot += l; }
  gL.font = `${font} ${size}px "Baskerville"`; const ws = [...text].map((ch) => gL.measureText(ch).width + size * spacing); const tw = ws.reduce((a, b) => a + b, 0) - size * spacing;
  let d = (tot - tw) / 2; const at = (dd) => { let i = 0; while (i < seg.length - 1 && dd > seg[i]) { dd -= seg[i]; i++; } const t = dd / seg[i]; const [x0, y0] = P[i], [x1, y1] = P[i + 1]; return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, Math.atan2(y1 - y0, x1 - x0)]; };
  [...text].forEach((ch, k) => { const w = ws[k] - size * spacing; const [x, y, a] = at(d + w / 2); gL.save(); gL.translate(x, y); gL.rotate(a); gL.fillText(ch, -w / 2, size * 0.35); gL.restore(); d += ws[k]; });
}
const LL = (lng, lat) => { const [x, y] = ll2px(lng, lat); return [x - CX0, y - CY0]; };
letterAlong('SERRA  DEL  CADÍ', [LL(1.635, 42.318), LL(1.69, 42.308), LL(1.75, 42.312)], 44, 'italic 600', 0.42);
letterAlong('SERRA  DEL  MOIXERÓ', [LL(1.80, 42.328), LL(1.86, 42.326), LL(1.93, 42.333)], 36, 'italic 600', 0.34);
letterAlong('MASSÍS  DEL  CARLIT', [LL(1.885, 42.548), LL(1.93, 42.556), LL(1.98, 42.552)], 38, 'italic 600', 0.36);
letterAlong('PUIGMAL', [LL(2.06, 42.398), LL(2.085, 42.402), LL(2.11, 42.41)], 36, 'italic 600', 0.5);
letterAlong('Segre', [LL(1.80, 42.373), LL(1.825, 42.378), LL(1.85, 42.386)], 36, 'italic 500', 0.22);
letterAlong('Segre', [LL(2.05, 42.454), LL(2.075, 42.456), LL(2.10, 42.462)], 32, 'italic 500', 0.2);
letterAlong('Querol', [LL(1.865, 42.512), LL(1.877, 42.494), LL(1.889, 42.478)], 28, 'italic 500', 0.18);
letterAlong('PUIGPEDRÓS', [LL(1.74, 42.474), LL(1.77, 42.470), LL(1.80, 42.468)], 28, 'italic 600', 0.3);
letterAlong('CAPCIR', [LL(2.06, 42.545), LL(2.085, 42.55), LL(2.11, 42.556)], 30, 'italic 600', 0.5);
gimg = gL.getImageData(0, 0, W4, H4).data; for (let i = 0; i < W4 * H4; i++) chB[i] = gimg[i * 4];
// clip all to inside the outline (with a tiny margin)
for (let y = 0; y < H4; y++) for (let x = 0; x < W4; x++) { const s = sdf[(y >> 1) * W2 + (x >> 1)]; if (s < -1) { const i = y * W4 + x; chR[i] = chG[i] = chB[i] = 0; } }
writeWebp(path.join(OUT, 'lines.webp'), W4, H4, [chR, chG, chB], { lossless: true });

// water at 2x for the colour pass
const water2 = new Float32Array(W2 * H2); for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { let s = 0; for (let k = 0; k < 4; k++) s += chR[(y * 2 + (k >> 1)) * W4 + x * 2 + (k & 1)]; water2[y * W2 + x] = s / 1020; }
const roads2 = new Float32Array(W2 * H2); for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) { let s = 0; for (let k = 0; k < 4; k++) s += chG[(y * 2 + (k >> 1)) * W4 + x * 2 + (k & 1)]; roads2[y * W2 + x] = s / 1020; }

// ---- forest density (2x) --------------------------------------------------------------------------
const forestRaw = new Float32Array(W2 * H2);
for (let i = 0; i < W2 * H2; i++) {
  const s = side(i);
  let f = smooth(-0.02, -0.32, lbb[i]) * (0.55 + 0.45 * smooth(0.04, 0.16, tex[i]));
  f *= 1 - smooth(-0.1, 0.6, redN[i]) * 0.5 * (s ? 0.4 : 1);
  f *= 1 - smooth(2150, 2450, h2[i]); // treeline
  f *= 1 - smooth(48, 62, slope[i]) * 0.8;
  forestRaw[i] = f * smooth(1.5, 5, sdf[i]);
}
const forest = blur(forestRaw, W2, H2, 1, 2);
for (let i = 0; i < forest.length; i++) { const n = fbm((i % W2) * 0.09, ((i / W2) | 0) * 0.09, 3); forest[i] = sdf[i] < -1 ? 0 : clamp(smooth(0.22, 0.62, forest[i] + (n - 0.5) * 0.22) * (1 - smooth(0.05, 0.4, water2[i]))); }
log('forest');

// ---- sun visibility (self shadow), z11 then upsampled --------------------------------------------
const hm = (h) => ((h - H0) * EXAG) / SCALE; // model metres
const pxm = MPP / SCALE; // model metres per z11 px
const vis1 = new Float32Array(N1);
const inside1 = new Uint8Array(N1); for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) inside1[y * CW + x] = hz[y * CW + x] > 0 && sdf[Math.min(H2 - 1, y * 2 + 1) * W2 + Math.min(W2 - 1, x * 2 + 1)] > -0.5 ? 1 : 0;
let HMAX = 0; for (let i = 0; i < N1; i++) if (inside1[i]) HMAX = Math.max(HMAX, hm(hz[i]));
const hIn = (X, Y) => { const xi = X | 0, yi = Y | 0; return inside1[yi * CW + xi] || inside1[yi * CW + xi + 1] || inside1[(yi + 1) * CW + xi] ? hAt(X, Y) : 0; };
{
  const samples = []; for (const de of [-1.6, 0, 1.6]) for (const da of [-3, 0, 3]) samples.push([SUN_EL + de, SUN_AZ + da]);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const i = y * CW + x; const h0 = inside1[i] ? hm(hz[i]) : 0; let v = 0;
    for (const [el, az] of samples) {
      const c = Math.cos((el * Math.PI) / 180), t = Math.tan((el * Math.PI) / 180); const dx = -Math.cos((az * Math.PI) / 180), dz = Math.sin((az * Math.PI) / 180); // z north => image y = -z
      let lit = 1;
      for (let s = 1.5; s < 420; s += s < 20 ? 0.75 : 1.5) { const X = x + dx * s, Y = y - dz * s; if (X < 0 || Y < 0 || X >= CW - 1 || Y >= CH - 1) break; const hh = hIn(X, Y); if (hh <= 0) continue; const ray = h0 + s * pxm * t; if (ray > HMAX) break; const d = hm(hh) - ray; if (d > 0) { lit = 0; break; } }
      v += lit;
    }
    vis1[i] = v / samples.length;
  }
}
const vis1b = blur(vis1, CW, CH, 1, 1);
log('sun visibility');

// ---- paint (2x): gouache colour ------------------------------------------------------------------
const P = {
  meadowLow: hex('#a3cf62'), meadowMid: hex('#8fc65a'), meadowFresh: hex('#79b957'), alpine: hex('#b7cb72'), alpineHigh: hex('#c4c58a'),
  forestBase: hex('#3c7a54'), rock: hex('#b4a896'), rockDark: hex('#958c80'), scree: hex('#c9bfae'), snow: hex('#f7f8fb'), snowShade: hex('#dce7f5'),
  water: hex('#2d5a8c'), road: hex('#c99a52'),
  fields: ['#c2dc74', '#b0d468', '#9cc85e', '#dccf86', '#8cc05a', '#a9cc66', '#7fb957', '#d8cc80', '#bad97f', '#c9de86', '#a3c95f', '#e2d690'].map(hex),
};
const R = new Uint8Array(W2 * H2), G = new Uint8Array(W2 * H2), B = new Uint8Array(W2 * H2);
// field parcels: jittered-grid voronoi, cell size ~ 7 px (2x ~ 200 m)
// field parcels: strips along the valley axis, cut at random lengths (like a cadastral sheet)
function parcel(x, y) {
  const a = 0.62, u0 = (x * Math.cos(a) + y * Math.sin(a)), v0 = (-x * Math.sin(a) + y * Math.cos(a));
  const v = v0 + 2.2 * Math.sin(u0 * 0.045) + 1.2 * Math.sin(u0 * 0.11 + 2), u = u0 + 1.5 * Math.sin(v0 * 0.07);
  const block = Math.floor(v / 26); const bh = hash2(block, 3); const rowH = 5.5 + 4 * bh; // rows of fields inside bigger blocks
  const vv = v - block * 26; const row = Math.floor(vv / rowH); const rid = block * 13 + row;
  const segL = 7 + 12 * hash2(rid, 7); const off = hash2(rid, 9) * segL; const seg = Math.floor((u + off) / segL);
  const id = hash2(rid * 31 + seg, 17);
  let eRow = Math.min(vv - row * rowH, (row + 1) * rowH - vv); if ((row + 1) * rowH > 26) eRow = Math.min(eRow, 26 - vv);
  const fu = u + off - seg * segL; let eSeg = Math.min(fu, segL - fu);
  // some fields split lengthwise
  if (hash2(rid * 31 + seg, 5) < 0.3) { const mid = rowH * (0.35 + 0.3 * hash2(rid, seg)); const dv = vv - row * rowH; eRow = Math.min(eRow, Math.abs(dv - mid)); }
  return [id + (hash2(rid * 31 + seg, 5) < 0.3 && (vv - row * rowH) > rowH * 0.5 ? 0.37 : 0) % 1, Math.min(eRow, eSeg)];
}
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x; const h = h2[i], sl = slope[i];
  if (h <= 0 && sdf[i] < -3) { R[i] = 230; G[i] = 226; B[i] = 214; continue; }
  const n1 = fbm(x * 0.035, y * 0.035, 4), n2 = fbm(x * 0.16 + 9, y * 0.16 + 3, 3), n3 = vnoise(x * 0.6, y * 0.6);
  // base meadow by altitude
  let c;
  const tAlt = smooth(1300, 1950, h + (n1 - 0.5) * 220), tHigh = smooth(2150, 2650, h + (n1 - 0.5) * 160);
  c = P.meadowMid.map((v, k) => mix(mix(v, P.meadowLow[k], smooth(0.4, 0.75, n1)), P.meadowFresh[k], smooth(0.55, 0.85, n2) * 0.5));
  c = c.map((v, k) => mix(v, P.alpine[k], tAlt)); c = c.map((v, k) => mix(v, P.alpineHigh[k], tHigh * 0.8));
  // field patchwork on the low flats
  const fieldT = (1 - smooth(5, 10, sl)) * (1 - smooth(1300, 1460, h + (n1 - 0.5) * 120)) * (1 - forest[i]);
  if (fieldT > 0.01) {
    const [id0, edge] = parcel(x, y); const id = id0 % 1; const fc = P.fields[Math.floor(id * P.fields.length)];
    // ortho tint per parcel: brighter fields lean to the straw tones
    const straw = smooth(0.2, 0.9, lbb[i]) * 0.2;
    let pc = fc.map((v, k) => mix(v, P.fields[3][k], straw));
    const e = 1 - smooth(0.15, 0.9, edge); // pigment gathers at the parcel border (hedgerow)
    pc = pc.map((v, k) => mix(v, [104, 150, 78][k], e * 0.45));
    // brush grain inside the parcel, aligned stripes (ploughed)
    const stripe = Math.sin((x * Math.cos(0.62) + y * Math.sin(0.62)) * (1.6 + id * 1.4) + id * 40) * 0.5 + 0.5;
    pc = pc.map((v) => v * (0.965 + 0.05 * stripe * (0.4 + 0.6 * n3)));
    c = c.map((v, k) => mix(v, pc[k], fieldT));
  }
  // rock & scree
  const rockT = clamp(smooth(34, 48, sl + (n2 - 0.5) * 12) + smooth(2380, 2700, h + (n1 - 0.5) * 200) * smooth(18, 30, sl) * 0.9);
  if (rockT > 0.01) {
    // brush streaks along the fall line
    const ax = aspE[i], ay = -aspN[i]; const along = x * ay - y * ax, across = x * ax + y * ay;
    const streak = vnoise(along * 0.9, across * 0.07) * 0.6 + vnoise(along * 2.1, across * 0.15) * 0.4;
    let rc = P.rock.map((v, k) => mix(v, P.rockDark[k], smooth(0.35, 0.8, streak)));
    rc = rc.map((v, k) => mix(v, P.scree[k], smooth(0.6, 0.9, n2) * 0.6));
    c = c.map((v, k) => mix(v, rc[k], rockT * 0.92));
  }
  // snow fields on the highest north faces
  const north = aspN[i]; const snowT = smooth(2520, 2760, h + north * 160 + (n2 - 0.5) * 240) * smooth(-0.3, 0.4, north + (n1 - 0.5)) * smooth(12, 22, sl + 10);
  if (snowT > 0.01) { const sc = P.snow.map((v, k) => mix(v, P.snowShade[k], smooth(0.4, 0.9, n3) * 0.6)); c = c.map((v, k) => mix(v, sc[k], clamp(snowT * 1.25))); }
  // forest base (stipples are drawn in the shader)
  const fT = forest[i]; if (fT > 0.01) { const fc = P.forestBase.map((v, k) => v * (0.92 + 0.16 * n2)); c = c.map((v, k) => mix(v, fc[k], fT * 0.9)); }
  // water: painted Prussian blue
  const wT = water2[i]; if (wT > 0.01) c = c.map((v, k) => mix(v, P.water[k], clamp(wT * 1.6)));
  // painter's modelling: creases a bit deeper, ridges lighter (gouache layering)
  const cv = clamp(curv[i] / 40, -1, 1);
  c = c.map((v) => v * (1 + cv * 0.07));
  // gentle hand variance of the wash
  const wash = (fbm(x * 0.012 + 40, y * 0.012 + 11, 3) - 0.5) * 0.08;
  c = c.map((v) => v * (1 + wash));
  R[i] = clamp(Math.round(c[0]), 0, 255); G[i] = clamp(Math.round(c[1]), 0, 255); B[i] = clamp(Math.round(c[2]), 0, 255);
}
writeWebp(path.join(OUT, 'paint.webp'), W2, H2, [R, G, B], { q: 88 });

// ---- mask (2x): R forest, G sun visibility, B outline sdf ----------------------------------------
const mR = new Uint8Array(W2 * H2), mG = new Uint8Array(W2 * H2), mB = new Uint8Array(W2 * H2);
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x; mR[i] = Math.round(forest[i] * 255);
  const X = (x + 0.5) / S2 - 0.5, Y = (y + 0.5) / S2 - 0.5, xi = clamp(Math.floor(X), 0, CW - 2), yi = clamp(Math.floor(Y), 0, CH - 2), fx = clamp(X - xi), fy = clamp(Y - yi);
  const v = mix(mix(vis1b[yi * CW + xi], vis1b[yi * CW + xi + 1], fx), mix(vis1b[(yi + 1) * CW + xi], vis1b[(yi + 1) * CW + xi + 1], fx), fy);
  mG[i] = Math.round(clamp(v) * 255);
  mB[i] = Math.round(clamp(128 + sdf[i] * 10, 0, 255));
}
writeWebp(path.join(OUT, 'mask.webp'), W2, H2, [mR, mG, mB], { q: 94 });

// ---- houses ----------------------------------------------------------------------------------------
const houses = []; const churches = [];
{
  const r = rng(1927);
  const taken = [];
  for (const p of [...places].sort((a, b) => b.pr - a.pr)) {
    const n = p.kind === 'town' ? 34 : p.pr >= 3 ? 16 : p.pr === 2 ? 8 : p.kind === 'isolated_dwelling' ? 1 : 3;
    const rad = (p.kind === 'town' ? 520 : p.pr >= 3 ? 330 : p.pr === 2 ? 200 : 110) / MPP; // z11 px
    const minD = 54 / MPP; // spacing (m)
    // church first, at the place point
    if (p.pr >= 1 && p.kind !== 'isolated_dwelling' && p.kind !== 'neighbourhood') { churches.push([+p.x.toFixed(2), +p.y.toFixed(2), +(r() * Math.PI).toFixed(2), p.pr >= 3 ? 1.25 : 1]); taken.push([p.x, p.y]); }
    let placed = 0, tries = 0;
    while (placed < n && tries < n * 60) {
      tries++; const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad * (0.35 + 0.65 * Math.min(1, tries / (n * 8)));
      const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; const i2 = Math.round(y * S2) * W2 + Math.round(x * S2);
      if (i2 < 0 || i2 >= W2 * H2 || sdf[i2] < 3 || slope[i2] > 24 || water2[i2] > 0.05 || forest[i2] > 0.5) continue;
      if (taken.some(([tx, ty]) => Math.hypot(tx - x, ty - y) < minD)) continue;
      // orient along the contour (houses sit across the slope), with some play
      const rot = Math.atan2(aspN[i2], aspE[i2]) + (r() - 0.5) * 0.6 + (r() < 0.3 ? Math.PI / 2 : 0);
      const s = 0.8 + r() * 0.45; houses.push([+x.toFixed(2), +y.toFixed(2), +rot.toFixed(2), +s.toFixed(2), r() < 0.12 ? 1 : 0]); taken.push([x, y]); placed++;
    }
  }
}
log('houses', houses.length, 'churches', churches.length);

// ---- peaks: snap to the local maximum ---------------------------------------------------------------
const peaks = [['Carlit', 1.932, 42.571], ['Puigpedrós', 1.762, 42.488], ['Tossa Plana de Lles', 1.657, 42.468], ['Puigmal', 2.117, 42.383], ['Vulturó (Cadí)', 1.662, 42.289], ['Tosa d’Alp', 1.887, 42.322], ['Cambra d’Ase', 2.105, 42.470]].map(([name, lng, lat]) => {
  let [x, y] = LL(lng, lat); let bx = x, by = y, bh = -1;
  for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) { const X = x + dx, Y = y + dy; if (sdf[Math.round(Y * S2) * W2 + Math.round(X * S2)] < 4) continue; const h = hAt(X, Y); if (h > bh) { bh = h; bx = X; by = Y; } }
  return { name, x: +bx.toFixed(2), y: +by.toFixed(2), alt: Math.round(bh) };
}).filter((p) => p.alt > 1500);
log('peaks', peaks.map((p) => p.name + ' ' + p.alt).join(', '));

// ---- flag atlas: hand-written names on paper flags ------------------------------------------------
const flagRects = []; let model_flagsAtlas;
{
  const AW = 2048, FH = 52; const items = [...places.map((p) => ({ t: p.name, peak: false })), ...peaks.map((p) => ({ t: p.name, peak: true }))];
  const tmp = createCanvas(10, 10).getContext('2d'); const font = (pk) => `${pk ? 'italic ' : ''}bold 30px "Bradley Hand"`;
  let x = 2, y = 2; const pos = [];
  for (const it of items) { tmp.font = font(it.peak); const w = Math.ceil(tmp.measureText(it.t).width) + 34; if (x + w > AW - 2) { x = 2; y += FH + 4; } pos.push([x, y, w]); x += w + 4; }
  const AH = Math.ceil((y + FH + 4) / 4) * 4;
  const c = createCanvas(AW, AH), g = c.getContext('2d');
  const r = rng(77);
  items.forEach((it, k) => {
    const [x0, y0, w] = pos[k]; const h = FH - 4, notch = 11, top = y0 + 2;
    g.save();
    // paper, with a swallow-tail notch
    g.beginPath(); g.moveTo(x0, top); g.lineTo(x0 + w, top + 1); g.lineTo(x0 + w - notch, top + h / 2); g.lineTo(x0 + w, top + h - 1); g.lineTo(x0, top + h); g.closePath();
    const gr = g.createLinearGradient(x0, top, x0, top + h);
    if (it.peak) { gr.addColorStop(0, '#f3f1ea'); gr.addColorStop(1, '#e3e3dc'); } else { gr.addColorStop(0, '#fbf3df'); gr.addColorStop(1, '#efe2c2'); }
    g.fillStyle = gr; g.fill();
    g.lineWidth = 1.6; g.strokeStyle = it.peak ? 'rgba(60,80,110,0.55)' : 'rgba(120,84,40,0.5)'; g.stroke();
    // paper fibres
    // ink
    g.font = font(it.peak); g.fillStyle = it.peak ? '#203a66' : '#3b2414'; g.textBaseline = 'middle';
    g.fillText(it.t, x0 + 10, top + h / 2 + 2);
    g.restore();
    flagRects.push([x0, y0, w, FH]);
  });
  const im = g.getImageData(0, 0, AW, AH).data; const ch = [0, 1, 2, 3].map((k) => { const a = new Uint8Array(AW * AH); for (let i = 0; i < AW * AH; i++) a[i] = im[i * 4 + k]; return a; });
  // un-premultiply is not needed (canvas getImageData is straight alpha)
  writeWebp(path.join(OUT, 'flags.webp'), AW, AH, ch, { q: 84, alpha: true });
  model_flagsAtlas = [AW, AH];
}

// ---- model.json ----------------------------------------------------------------------------------
const model = {
  crop: { x0: CX0, y0: CY0, w: CW, h: CH, z: 11, tx0: 1032, ty0: 755 }, mpp: MPP, scale: SCALE, exag: EXAG, h0: H0, sun: SUN.map((v) => +v.toFixed(5)),
  outline: rings.slice(0, 3),
  places: places.map((p) => ({ n: p.name, k: p.kind, p: p.pr, a: p.alt, d: p.desc, x: +p.x.toFixed(2), y: +p.y.toFixed(2) })),
  peaks, houses, churches, flags: flagRects, flagsAtlas: model_flagsAtlas,
};
fs.writeFileSync(path.join(OUT, 'model.json'), JSON.stringify(model));
log('model.json', (fs.statSync(path.join(OUT, 'model.json')).size / 1024).toFixed(0) + ' KB');

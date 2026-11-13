// Stage 1: extended heightfield + land-cover classes on the z11 grid (≈56 m/px).
import { dem, mosaic, ll2px } from './load.mjs';
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
const OUT = process.argv[2];
const PAD = 320;
const d = await dem('dem');
const W = d.W + PAD * 2, H = d.H + PAD * 2;
// --- rasterise sector (alta=1 / baixa=2) via canvas polygons
const muni = JSON.parse(fs.readFileSync(new URL('../../../public/data/municipalities.geojson', import.meta.url)));
const sc = createCanvas(d.W, d.H), sg = sc.getContext('2d');
for (const f of muni.features) {
  sg.fillStyle = f.properties.sector === 'alta' ? '#010000' : '#020000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const p of polys) for (const ring of p) ring.forEach(([lng, lat], i) => { const [x, y] = ll2px(lng, lat); i ? sg.lineTo(x, y) : sg.moveTo(x, y); });
  sg.fill('evenodd');
}
const sd = sg.getImageData(0, 0, d.W, d.H).data;
const sector = new Uint8Array(d.W * d.H); for (let i = 0; i < sector.length; i++) sector[i] = sd[i * 4];
// grow sector to the dem margin
for (let it = 0; it < 12; it++) for (let y = 1; y < d.H - 1; y++) for (let x = 1; x < d.W - 1; x++) { const i = y * d.W + x; if (!sector[i]) { const n = sector[i - 1] || sector[i + 1] || sector[i - d.W] || sector[i + d.W]; if (n) sector[i] = n; } }
// --- imagery z12 downsampled + texture
const ph = await mosaic('imagery', 12);
const n0 = d.W * d.H;
const R = new Float32Array(n0), G = new Float32Array(n0), B = new Float32Array(n0), A = new Float32Array(n0), V = new Float32Array(n0);
for (let y = 0; y < d.H; y++) for (let x = 0; x < d.W; x++) {
  let r = 0, g = 0, b = 0, a = 0, l2 = 0, l1 = 0;
  for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) { const o = ((y * 2 + j) * ph.W + x * 2 + k) * 4; r += ph.data[o]; g += ph.data[o + 1]; b += ph.data[o + 2]; a += ph.data[o + 3]; const l = ph.data[o] + ph.data[o + 1] + ph.data[o + 2]; l1 += l; l2 += l * l; }
  const i = y * d.W + x; R[i] = r / 4; G[i] = g / 4; B[i] = b / 4; A[i] = a / 4; V[i] = Math.sqrt(Math.max(0, l2 / 4 - (l1 / 4) ** 2));
}
// per-sector percentile of luminance and greenness
const L = new Float32Array(n0); for (let i = 0; i < n0; i++) L[i] = (R[i] + G[i] + B[i]) / 3;
const pct = new Float32Array(n0);
for (const s of [1, 2]) {
  const idx = []; for (let i = 0; i < n0; i++) if (sector[i] === s && A[i] > 200) idx.push(i);
  idx.sort((a, b) => L[a] - L[b]); idx.forEach((i, k) => { pct[i] = k / idx.length; });
}
// --- extended height
const h = new Float32Array(W * H), known = new Uint8Array(W * H);
for (let y = 0; y < d.H; y++) for (let x = 0; x < d.W; x++) { const v = d.h[y * d.W + x]; if (v > 0) { h[(y + PAD) * W + x + PAD] = v; known[(y + PAD) * W + x + PAD] = 1; } }
for (let it = 0; it < 3; it++) { const k2 = Uint8Array.from(known); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (k2[i] && (!k2[i - 1] || !k2[i + 1] || !k2[i - W] || !k2[i + W])) known[i] = 0; } }
for (let i = 0; i < W * H; i++) if (!known[i]) h[i] = 0;
// push-pull fill
function pushPull(val, msk, w, hh) {
  if (w <= 2 || hh <= 2) { let s = 0, c = 0; for (let i = 0; i < w * hh; i++) if (msk[i]) { s += val[i]; c++; } const m = c ? s / c : 1500; return Float32Array.from({ length: w * hh }, (_, i) => msk[i] ? val[i] : m); }
  const w2 = Math.ceil(w / 2), h2 = Math.ceil(hh / 2), v2 = new Float32Array(w2 * h2), m2 = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { let s = 0, c = 0; for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) { const xx = x * 2 + k, yy = y * 2 + j; if (xx < w && yy < hh && msk[yy * w + xx]) { s += val[yy * w + xx]; c++; } } if (c) { v2[y * w2 + x] = s / c; m2[y * w2 + x] = 1; } }
  const f2 = pushPull(v2, m2, w2, h2), out = new Float32Array(w * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (msk[i]) { out[i] = val[i]; continue; } const fx = Math.min(w2 - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h2 - 1, Math.max(0, (y - 0.5) / 2)); const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w2 - 1, x0 + 1), y1 = Math.min(h2 - 1, y0 + 1), ax = fx - x0, ay = fy - y0; out[i] = (f2[y0 * w2 + x0] * (1 - ax) + f2[y0 * w2 + x1] * ax) * (1 - ay) + (f2[y1 * w2 + x0] * (1 - ax) + f2[y1 * w2 + x1] * ax) * ay; }
  return out;
}
const filled = pushPull(h, known, W, H);
// distance to known (chamfer)
const dist = new Float32Array(W * H).fill(1e9); for (let i = 0; i < W * H; i++) if (known[i]) dist[i] = 0;
for (let y = 1; y < H; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; dist[i] = Math.min(dist[i], dist[i - 1] + 1, dist[i - W] + 1, dist[i - W - 1] + 1.414, dist[i - W + 1] + 1.414); }
for (let y = H - 2; y >= 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; dist[i] = Math.min(dist[i], dist[i + 1] + 1, dist[i + W] + 1, dist[i + W + 1] + 1.414, dist[i + W - 1] + 1.414); }
// fractal noise (value noise)
function hash(x, y) { let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); n ^= n >>> 16; n = Math.imul(n, 2246822519); return ((n ^ (n >>> 13)) >>> 0) / 4294967295; }
function grad(ix, iy, x, y) { const a = hash(ix, iy) * Math.PI * 2; return Math.cos(a) * (x - ix) + Math.sin(a) * (y - iy); }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10); return 0.5 + 0.75 * ((grad(xi, yi, x, y) * (1 - u) + grad(xi + 1, yi, x, y) * u) * (1 - v) + (grad(xi, yi + 1, x, y) * (1 - u) + grad(xi + 1, yi + 1, x, y) * u) * v); }
function ridged(x, y) { let s = 0, a = 0.5, f = 1; for (let o = 0; o < 6; o++) { s += a * (1 - Math.abs(vnoise(x * f, y * f) * 2 - 1)); a *= 0.5; f *= 2.03; } return s; }
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x; if (known[i]) continue;
  const k = Math.min(1, dist[i] / 50);
  const r = ridged(x / 110 + 0.37 * vnoise(x / 90, y / 90), y / 110);
  const sAx = ((x - PAD - 660) * Math.sin(58 * Math.PI / 180) - (y - PAD - 470) * Math.cos(58 * Math.PI / 180));
  const far = Math.min(1, Math.max(0, (sAx + 60) / 260));
  const fall = Math.min(1, Math.max(0, (dist[i] - 30) / 140)) * (1 - far);
  const rise = Math.min(1, Math.max(0, (dist[i] - 3) / 45)); const rs = rise * rise * (3 - 2 * rise);
  const ring = 2150 + (r - 0.4) * 1500;
  const base = filled[i] * (1 - 0.2 * k) + (r - 0.42) * 1300 * k + 200 * k;
  const out = Math.min(1, Math.max(0, (dist[i] - 45) / 50));
  const v = (base * (1 - rs * far) + ring * rs * far) * (1 - out * far) + 300 * out * far;
  filled[i] = v * (1 - fall) + (800 + (r - 0.4) * 500) * fall;
}
// smooth the seam lightly
const hh = Float32Array.from(filled);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!known[i] && dist[i] < 8) hh[i] = (filled[i] * 4 + filled[i - 1] + filled[i + 1] + filled[i - W] + filled[i + W]) / 8; }
// --- classes on extended grid: 0 outside, 1 meadow, 2 forest, 3 rock/alpine, 4 water, 5 urban
const cls = new Uint8Array(W * H), photo = new Uint8Array(W * H * 3);
for (let y = 0; y < d.H; y++) for (let x = 0; x < d.W; x++) {
  const i = y * d.W + x, o = (y + PAD) * W + x + PAD;
  if (A[i] < 128 || !d.h[i]) continue;
  photo[o * 3] = R[i]; photo[o * 3 + 1] = G[i]; photo[o * 3 + 2] = B[i];
  const e = d.h[i], p = pct[i];
  const sat = (Math.max(R[i], G[i], B[i]) - Math.min(R[i], G[i], B[i])) / Math.max(1, Math.max(R[i], G[i], B[i]));
  let c = 1;
  if (p < 0.33 && e < 2350) c = 2;
  if (e > 2350 || (p > 0.78 && e > 2000)) c = 3;
  const sl = Math.abs(d.h[i + 1] - d.h[i - 1]) + Math.abs(d.h[i + d.W] - d.h[i - d.W]);
  if (p < 0.08 && V[i] < 12 && sl < 25 && (e > 1900 || sector[i] === 1)) c = 4;
  if (p > 0.85 && sat < 0.18 && e < 1800 && V[i] > 22) c = 5;
  cls[o] = c;
}
fs.writeFileSync(OUT + '/world.bin', Buffer.concat([Buffer.from(new Int32Array([W, H, PAD]).buffer), Buffer.from(hh.buffer), Buffer.from(cls.buffer), Buffer.from(known.buffer), Buffer.from(photo.buffer)]));
// preview classes
const c = createCanvas(W, H), g = c.getContext('2d'), im = g.createImageData(W, H);
const pal = [[200, 200, 220], [170, 210, 100], [30, 90, 70], [160, 140, 130], [30, 60, 200], [220, 80, 40]];
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; const sh = Math.max(0.3, Math.min(1.2, 0.8 + (hh[i - 1] - hh[i + 1] + hh[i - W] - hh[i + W]) / 250)); const p = pal[cls[i]]; im.data[i * 4] = p[0] * sh; im.data[i * 4 + 1] = p[1] * sh; im.data[i * 4 + 2] = p[2] * sh; im.data[i * 4 + 3] = 255; }
g.putImageData(im, 0, 0); fs.writeFileSync(OUT + '/classes.png', await c.encode('png'));
console.log('world', W, H);

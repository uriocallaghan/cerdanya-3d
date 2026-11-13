// Offline bake for «Llanterna màgica».
// Produces public/propostes/llanterna/data/height.webp (R,G = metres, 16-bit, outside filled with decaying ridges)
// and land.webp (R = forest fraction, G = log flow accumulation, B = field tone, A = inside mask).
// run from repo root: node scripts/propostes/llanterna/bake.mjs
import sharp from 'sharp';
import fs from 'node:fs';
const ROOT = 'public/tiles/v2';
const OUT = 'public/propostes/llanterna/data';
fs.mkdirSync(OUT, { recursive: true });
const X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256;

async function raw(path) {
  if (!fs.existsSync(path)) return null;
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
// --- DEM
const hgt = new Float32Array(W * H);
const inside = new Uint8Array(W * H);
for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) {
  const t = await raw(`${ROOT}/dem/11/${X0 + tx}/${Y0 + ty}.webp`);
  const ins = await raw(`${ROOT}/inset/11/${X0 + tx}/${Y0 + ty}.webp`);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * 4, o = (ty * 256 + y) * W + tx * 256 + x;
    if (t) { const m = t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768; hgt[o] = m > 100 ? m : 0; }
    if (ins) { const m = ins.data[i] * 256 + ins.data[i + 1] + ins.data[i + 2] / 256 - 32768; inside[o] = m > 100 ? 1 : 0; }
  }
}
const hgt0 = Float32Array.from(hgt);
// --- fill outside with BFS, decaying + noisy ridges so that far skylines stay plausible
function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function fbm(x, y) { let s = 0, a = 0.5, f = 1; for (let k = 0; k < 5; k++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
{
  // push-pull fill of the empty outside, then decay with distance + fbm ridges (distant Pyrenean ranges)
  const valid = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) valid[i] = hgt[i] > 0 ? 1 : 0;
  const levels = [{ w: W, h: H, v: Float32Array.from(hgt), m: Float32Array.from(valid) }];
  while (levels[levels.length - 1].w > 4) {
    const L = levels[levels.length - 1], w = Math.ceil(L.w / 2), h = Math.ceil(L.h / 2), v = new Float32Array(w * h), m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const xx = Math.min(L.w - 1, 2 * x + dx), yy = Math.min(L.h - 1, 2 * y + dy), j = yy * L.w + xx; s += L.v[j] * L.m[j]; n += L.m[j]; }
      m[y * w + x] = n > 0 ? 1 : 0; v[y * w + x] = n > 0 ? s / n : 0; }
    levels.push({ w, h, v, m });
  }
  for (let k = levels.length - 2; k >= 0; k--) { const L = levels[k], U = levels[k + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) { const i = y * L.w + x; if (L.m[i]) continue;
      const fx = Math.min(U.w - 1.001, Math.max(0, (x - 0.5) / 2)), fy = Math.min(U.h - 1.001, Math.max(0, (y - 0.5) / 2)); const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
      const g = (xx, yy) => U.v[Math.min(U.h - 1, yy) * U.w + Math.min(U.w - 1, xx)];
      L.v[i] = (g(x0, y0) * (1 - ax) + g(x0 + 1, y0) * ax) * (1 - ay) + (g(x0, y0 + 1) * (1 - ax) + g(x0 + 1, y0 + 1) * ax) * ay; L.m[i] = 1; } }
  // distance to valid (two-pass chamfer)
  const dist = new Float32Array(W * H); for (let i = 0; i < W * H; i++) dist[i] = valid[i] ? 0 : 1e9;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) dist[i] = Math.min(dist[i], dist[i - 1] + 1); if (y) dist[i] = Math.min(dist[i], dist[i - W] + 1); if (x && y) dist[i] = Math.min(dist[i], dist[i - W - 1] + 1.414); if (y && x < W - 1) dist[i] = Math.min(dist[i], dist[i - W + 1] + 1.414); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) dist[i] = Math.min(dist[i], dist[i + 1] + 1); if (y < H - 1) dist[i] = Math.min(dist[i], dist[i + W] + 1); if (x < W - 1 && y < H - 1) dist[i] = Math.min(dist[i], dist[i + W + 1] + 1.414); if (y < H - 1 && x) dist[i] = Math.min(dist[i], dist[i + W - 1] + 1.414); }
  const base = levels[0].v;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (valid[i]) continue; const d = dist[i];
    const t = Math.min(1, Math.max(0, (d - 14) / 50)); const ridged = 1 - Math.abs(fbm(x / 55, y / 55) * 2 - 1);
    hgt[i] = base[i] - Math.min(500, Math.max(0, d - 10) * 1.2) + t * (ridged - 0.55) * 900; }
  // the Segre leaves westwards from Martinet towards la Seu: carve a V valley so the outlet reads
  const px = (lng) => ((lng + 180) / 360 * 2048 - X0) * 256;
  const py = (lat) => { const s = Math.sin(lat * Math.PI / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 - Y0) * 256; };
  const ax = px(1.70), ay = py(42.36), bx = px(1.30), by = py(42.355);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (valid[i]) continue;
    const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy; let t = ((x - ax) * vx + (y - ay) * vy) / L2; if (t < 0) continue; t = Math.min(1, t);
    const dp = Math.hypot(x - (ax + vx * t), y - (ay + vy * t)); hgt[i] = Math.min(hgt[i], 960 - t * 260 + dp * 22 + (fbm(x / 9, y / 9) - 0.5) * 60); }
}
// --- light smoothing of the filled outside only
// --- priority flood + D8 flow accumulation (inside only matters)
const dem = Float32Array.from(hgt0);
{
  // binary heap on dem values
  const N = W * H, heap = new Int32Array(N), done = new Uint8Array(N); let hs = 0;
  const less = (a, b) => dem[a] < dem[b];
  const push = (i) => { let k = hs++; heap[k] = i; while (k > 0) { const p = (k - 1) >> 1; if (less(heap[k], heap[p])) { const t = heap[k]; heap[k] = heap[p]; heap[p] = t; k = p; } else break; } };
  const pop = () => { const r = heap[0]; heap[0] = heap[--hs]; let k = 0; for (;;) { const l = 2 * k + 1, rr = l + 1; let m = k; if (l < hs && less(heap[l], heap[m])) m = l; if (rr < hs && less(heap[rr], heap[m])) m = rr; if (m === k) break; const t = heap[k]; heap[k] = heap[m]; heap[m] = t; k = m; } return r; };
  for (let x = 0; x < W; x++) { for (const y of [0, H - 1]) { const i = y * W + x; if (!done[i]) { done[i] = 1; push(i); } } }
  for (let y = 0; y < H; y++) { for (const x of [0, W - 1]) { const i = y * W + x; if (!done[i]) { done[i] = 1; push(i); } } }
  while (hs) { const i = pop(); const x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (done[j]) continue; done[j] = 1; if (dem[j] <= dem[i]) dem[j] = dem[i] + 0.001; push(j); } }
}
const order = Array.from({ length: W * H }, (_, i) => i).sort((a, b) => dem[b] - dem[a]);
const acc = new Float32Array(W * H).fill(1);
for (const i of order) { const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; const d = (dem[i] - dem[j]) / Math.hypot(dx, dy); if (d > bd) { bd = d; best = j; } }
  if (best >= 0) acc[best] += acc[i]; }
// --- imagery z12 → forest fraction & field tone at z11 grid
const IW = W * 2, IH = H * 2; const img = new Uint8ClampedArray(IW * IH * 4);
for (let ty = 0; ty < NY * 2; ty++) for (let tx = 0; tx < NX * 2; tx++) {
  const t = await raw(`${ROOT}/imagery/12/${X0 * 2 + tx}/${Y0 * 2 + ty}.webp`); if (!t) continue;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * 4, o = ((ty * 256 + y) * IW + tx * 256 + x) * 4; for (let c = 0; c < 4; c++) img[o + c] = t.data[i + c]; }
}
// luminance and local mean (box blur radius 24 at z12) for source-independent normalisation
const lum = new Float32Array(IW * IH), al = new Float32Array(IW * IH), grn = new Float32Array(IW * IH);
for (let i = 0; i < IW * IH; i++) { const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2]; al[i] = img[i * 4 + 3] > 128 ? 1 : 0; lum[i] = (0.3 * r + 0.59 * g + 0.11 * b) * al[i]; grn[i] = (g - (r + b) / 2) * al[i]; }
function boxBlur(src, w, h, r) { const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out; }
const mL = boxBlur(lum, IW, IH, 30), mA = boxBlur(al, IW, IH, 30);
const land = Buffer.alloc(W * H * 4);
const hb = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const o = y * W + x; let f = 0, tone = 0, n = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const i = (2 * y + dy) * IW + 2 * x + dx; if (!al[i]) continue; const m = mL[i] / Math.max(1e-3, mA[i]); const rel = lum[i] / Math.max(1, m);
    f += rel < 0.78 ? 1 : rel < 0.9 ? 0.5 : 0; tone += rel; n++; }
  f = n ? f / n : 0; tone = n ? tone / n : 1;
  land[o * 4] = Math.round(f * 255);
  land[o * 4 + 1] = Math.min(255, Math.round(Math.log2(acc[o]) * 14));
  land[o * 4 + 2] = Math.max(0, Math.min(255, Math.round((tone - 0.5) * 200)));
  land[o * 4 + 3] = inside[o] ? 255 : hgt0[o] > 0 ? 254 : 253; // 255 inside, 254 real data margin, 253 synthetic fill
  const m = Math.max(0, Math.min(65535, Math.round(hgt[o])));
  hb[o * 4] = m >> 8; hb[o * 4 + 1] = m & 255; hb[o * 4 + 2] = 0; hb[o * 4 + 3] = 255;
}
await sharp(hb, { raw: { width: W, height: H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/height.webp`);
await sharp(land, { raw: { width: W, height: H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/land.webp`);
// previews for eyeballing
const pv = Buffer.alloc(W * H * 3);
for (let o = 0; o < W * H; o++) { const f = land[o * 4] / 255, r = land[o * 4 + 1] > 150 ? 1 : 0; const h = Math.max(0, Math.min(1, (hgt[o] - 900) / 2100));
  pv[o * 3] = r ? 40 : 255 * h * (1 - f * 0.6); pv[o * 3 + 1] = r ? 90 : 255 * h * (1 - f * 0.2) ; pv[o * 3 + 2] = r ? 255 : 255 * h * (1 - f * 0.7) * (inside[o] ? 1 : 0.5); }
await sharp(pv, { raw: { width: W, height: H, channels: 3 } }).png().toFile(process.argv[2] || '/tmp/llanterna-preview.png');
console.log('ok', fs.statSync(`${OUT}/height.webp`).size, fs.statSync(`${OUT}/land.webp`).size);

// Trencadís — offline bake. Run from the repo root:
//   node scripts/propostes/trencadis/bake.mjs [debugDir]
// Reads the shared DEM / inset / orthophoto tiles and the geojson, and writes
//   public/propostes/trencadis/data/hm.webp  : R,G = height in decimetres (16 bit), B = land-cover class
//   public/propostes/trencadis/data/aux.webp : R = 128 + signed distance to the outline (px, inside > 0),
//                                              G = river strength, B = detail (shard density)
// The orthophoto is used only as information (classification), never shipped.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'fs';

const DBG = process.argv[2];
const W = 1280, H = 1024, X0 = 1032, Y0 = 755, Z = 11;
const OUT = 'public/propostes/trencadis/data';
fs.mkdirSync(OUT, { recursive: true });

async function stitch(dir, z, x0, y0, nx, ny) {
  const c = createCanvas(nx * 256, ny * 256), g = c.getContext('2d');
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) {
    const f = `public/tiles/v2/${dir}/${z}/${x0 + x}/${y0 + y}.webp`;
    if (fs.existsSync(f)) g.drawImage(await loadImage(f), x * 256, y * 256);
  }
  return g.getImageData(0, 0, nx * 256, ny * 256).data;
}
const decode = (d, i) => d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;

const dem = await stitch('dem', 11, X0, Y0, 5, 4);
const ins = await stitch('inset', 11, X0, Y0, 5, 4);
const N = W * H;
const h = new Float32Array(N), mask = new Uint8Array(N);
for (let i = 0; i < N; i++) { h[i] = Math.max(0, decode(dem, i)); mask[i] = decode(ins, i) > 1 ? 1 : 0; }

// --- geo helpers (z11 pixel space of this grid)
const lng2px = (lng) => ((lng + 180) / 360) * 2048 * 256 - X0 * 256;
const lat2px = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 * 256 - Y0 * 256; };

// --- sector mask (1 = alta / IGN, 2 = baixa / ICGC)
const muni = JSON.parse(fs.readFileSync('public/data/municipalities.geojson'));
const sc = createCanvas(W, H), sg = sc.getContext('2d');
sg.fillStyle = '#000'; sg.fillRect(0, 0, W, H);
for (const f of muni.features) {
  sg.fillStyle = f.properties.sector === 'alta' ? '#010000' : '#020000';
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  sg.beginPath();
  for (const poly of polys) for (const ring of poly) ring.forEach(([lo, la], k) => (k ? sg.lineTo : sg.moveTo).call(sg, lng2px(lo), lat2px(la)));
  sg.fill('evenodd');
}
const sd = sg.getImageData(0, 0, W, H).data;
const side = new Uint8Array(N);
for (let i = 0; i < N; i++) side[i] = sd[i * 4];
// fill unknown inside pixels with nearest known
for (let pass = 0; pass < 20; pass++) for (let i = 0; i < N; i++) if (!side[i]) { const x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && side[yy * W + xx]) { side[i] = side[yy * W + xx]; break; } } }

// --- imagery at z12, reduced to z11 mean colour + local texture
const img = await stitch('imagery', 12, X0 * 2, Y0 * 2, 10, 8);
const W2 = W * 2;
const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N), T = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0, n = 0, s1 = 0, s2 = 0;
  for (let dy = -1; dy < 3; dy++) for (let dx = -1; dx < 3; dx++) {
    const xx = Math.min(W2 - 1, Math.max(0, x * 2 + dx)), yy = Math.min(H * 2 - 1, Math.max(0, y * 2 + dy));
    const j = (yy * W2 + xx) * 4;
    if (img[j + 3] < 128) continue;
    const l = 0.3 * img[j] + 0.59 * img[j + 1] + 0.11 * img[j + 2];
    s1 += l; s2 += l * l;
    if (dx >= 0 && dx < 2 && dy >= 0 && dy < 2) { r += img[j]; g += img[j + 1]; b += img[j + 2]; n++; }
  }
  const i = y * W + x;
  if (n) { R[i] = r / n; G[i] = g / n; B[i] = b / n; }
  const m = s1 / 16; T[i] = Math.sqrt(Math.max(0, s2 / 16 - m * m));
}

// per-side rank normalisation of three features
function rankFeature(f) {
  const out = new Float32Array(N);
  for (const s of [1, 2]) {
    const idx = []; for (let i = 0; i < N; i++) if (mask[i] && side[i] === s) idx.push(i);
    idx.sort((a, b) => f[a] - f[b]);
    idx.forEach((i, k) => (out[i] = k / (idx.length - 1)));
  }
  return out;
}
const lum = new Float32Array(N), grn = new Float32Array(N), red = new Float32Array(N), yel = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const s = R[i] + G[i] + B[i] + 1;
  lum[i] = 0.3 * R[i] + 0.59 * G[i] + 0.11 * B[i];
  grn[i] = (G[i] - 0.5 * (R[i] + B[i])) / s;
  red[i] = (R[i] - G[i]) / s;
  yel[i] = (R[i] + G[i] - 2 * B[i]) / s;
}
const Lr = rankFeature(lum), Gr = rankFeature(grn), Rr = rankFeature(red), Tr = rankFeature(T), Yr = rankFeature(yel);

// --- slope
const MPX = 56.4;
const slope = new Float32Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x;
  const dx = (h[i + 1] - h[i - 1]) / (2 * MPX), dy = (h[i + W] - h[i - W]) / (2 * MPX);
  slope[i] = Math.hypot(dx, dy);
}

// --- rivers: priority-flood + D8 accumulation
const filled = Float32Array.from(h);
{
  const done = new Uint8Array(N);
  // binary heap
  const heap = []; const push = (i) => { heap.push(i); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (filled[heap[p]] <= filled[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && filled[heap[l]] < filled[heap[m]]) m = l; if (r < heap.length && filled[heap[r]] < filled[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < N; i++) if (!mask[i]) { done[i] = 1; const x = i % W, y = (i / W) | 0; let edge = false; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && mask[yy * W + xx]) edge = true; } if (edge) { filled[i] = 0; push(i); } }
  while (heap.length) {
    const i = pop(), x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx; if (done[j]) continue; done[j] = 1;
      filled[j] = Math.max(filled[j], filled[i] + 0.01); push(j);
    }
  }
}
const acc = new Float32Array(N).fill(1), down = new Int32Array(N).fill(-1);
{
  for (let i = 0; i < N; i++) {
    if (!mask[i]) continue; const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx; const d = (filled[i] - filled[j]) / Math.hypot(dx, dy);
      if (d > bd) { bd = d; best = j; }
    }
    down[i] = best;
  }
  const order = []; for (let i = 0; i < N; i++) if (mask[i]) order.push(i);
  order.sort((a, b) => filled[b] - filled[a]);
  for (const i of order) if (down[i] >= 0) acc[down[i]] += acc[i];
}
// river strength: rasterise discs along channels with width by accumulation
const riv = new Float32Array(N);
const RIVER_MIN = 6000; // cells (~8 km²)
for (let i = 0; i < N; i++) {
  if (!mask[i] || acc[i] < RIVER_MIN) continue;
  const s = Math.log(acc[i] / RIVER_MIN) / Math.log(120000 / RIVER_MIN); // 0..1+
  const rad = 1.0 + 2.2 * Math.min(1, s) ** 1.5;
  const x = i % W, y = (i / W) | 0, rr = Math.ceil(rad);
  for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
    const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const d = Math.hypot(dx, dy); if (d > rad) continue;
    const j = yy * W + xx; riv[j] = Math.max(riv[j], 0.35 + 0.65 * Math.min(1, s));
  }
}

// --- lakes: flat + dark + not river (high lakes), plus the Estany de Puigcerdà
const lake = new Uint8Array(N);
for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
  const i = y * W + x; if (!mask[i]) continue;
  let mx = -1e9, mn = 1e9;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const v = h[i + dy * W + dx]; mx = Math.max(mx, v); mn = Math.min(mn, v); }
  if (mx - mn < 1.5 && h[i] > 1500 && Lr[i] < 0.25) lake[i] = 1;
}
// grow lakes over adjacent flat dark pixels
for (let pass = 0; pass < 3; pass++) for (let i = W; i < N - W; i++) if (!lake[i] && mask[i] && (lake[i - 1] || lake[i + 1] || lake[i - W] || lake[i + W]) && Math.abs(h[i] - h[i - 1]) < 1.5 && Math.abs(h[i] - h[i + W]) < 1.5 && Lr[i] < 0.35 && h[i] > 1500) lake[i] = 1;
{ // Estany de Puigcerdà (small; exaggerate to ~2 px radius)
  const ex = lng2px(1.9262), ey = lat2px(42.4366);
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (dx * dx + dy * dy <= 3.2) lake[Math.round(ey + dy) * W + Math.round(ex + dx)] = 1;
}

// --- villages
const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features;
const vill = new Float32Array(N);
for (const f of places) {
  const k = f.properties.kind, p = f.properties.priority;
  if (!['village', 'town', 'hamlet'].includes(k)) continue;
  const rad = { 4: 9, 3: 5.5, 2: 3.4, 1: 1.9 }[p] || 1.6;
  const cx = lng2px(f.geometry.coordinates[0]), cy = lat2px(f.geometry.coordinates[1]);
  const rr = Math.ceil(rad * 1.8);
  for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) {
    const x = Math.round(cx + dx), y = Math.round(cy + dy); if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const i = y * W + x; if (!mask[i]) continue;
    const d = Math.hypot(x - cx, y - cy) / rad;
    let v = d < 1 ? 1 : 0;
    if (d >= 1 && d < 1.8 && Lr[i] > 0.6 && Gr[i] < 0.45 && Tr[i] > 0.5) v = 0.8; // built-up fringe
    vill[i] = Math.max(vill[i], v);
  }
}
// larger built-up areas (Puigcerdà, Font-romeu, Bourg-Madame…) from bright textured low-green pixels near places
// handled by the fringe rule above.

// --- classes
// 0 outside, 1 meadow, 2 pasture (alpine / dry grass), 3 forest, 4 wheat field, 5 ochre field,
// 6 rock, 7 snow, 8 water, 9 village, 10 riparian trees
const cls = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  if (!mask[i]) continue;
  const a = h[i], s = slope[i];
  let c;
  if (lake[i]) c = 8;
  else if (riv[i] > 0) c = 8;
  else if (vill[i] > 0.5) c = 9;
  else if (a > 2650 && Lr[i] > 0.55) c = 7;
  else if (a > 2250 && (Gr[i] < 0.42 || Lr[i] > 0.8) && Lr[i] > 0.4) c = 6;
  else if (a < 2350 && Lr[i] < 0.34) c = 3;
  else if (a > 2150) c = 2;
  else if (a < 1450 && s < 0.12) {
    if (Gr[i] > 0.55) c = 1; else if (Rr[i] > 0.78) c = 5; else if (Yr[i] > 0.5 || Lr[i] > 0.6) c = 4; else c = 1;
  } else c = Gr[i] > 0.55 ? 1 : 2;
  if (c === 3 && a < 1250 && s < 0.08) c = 10; // tree lines on the plain
  if (c === 6 && s < 0.25 && Gr[i] > 0.3) c = 2;
  cls[i] = c;
}
// mode filter (keeps water/village untouched)
const cls2 = Uint8Array.from(cls);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!mask[i] || cls[i] === 8 || cls[i] === 9) continue;
  const cnt = new Uint8Array(11);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[cls[i + dy * W + dx]]++;
  let best = cls[i], bc = 0; for (let k = 1; k < 11; k++) if (k !== 8 && k !== 9 && cnt[k] > bc) { bc = cnt[k]; best = k; }
  if (bc >= 5) cls2[i] = best;
}

// --- signed distance to outline (Felzenszwalb EDT)
function edt(isFeature) {
  const INF = 1e12, f = new Float64Array(Math.max(W, H)), d = new Float64Array(N);
  for (let i = 0; i < N; i++) d[i] = isFeature(i) ? 0 : INF;
  const v = new Int32Array(Math.max(W, H)), z = new Float64Array(Math.max(W, H) + 1), dd = new Float64Array(Math.max(W, H));
  const pass = (n, get, set) => {
    for (let q = 0; q < n; q++) f[q] = get(q);
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s; do { const r = v[k]; s = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r); } while (s <= z[k] && --k >= 0);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; dd[q] = (q - v[k]) ** 2 + f[v[k]]; }
    for (let q = 0; q < n; q++) set(q, dd[q]);
  };
  for (let x = 0; x < W; x++) pass(H, (y) => d[y * W + x], (y, val) => (d[y * W + x] = val));
  for (let y = 0; y < H; y++) pass(W, (x) => d[y * W + x], (x, val) => (d[y * W + x] = val));
  for (let i = 0; i < N; i++) d[i] = Math.sqrt(d[i]);
  return d;
}
const dIn = edt((i) => !mask[i]);   // distance from outside, for inside pixels
const dOut = edt((i) => !!mask[i]); // distance from inside, for outside pixels
const sdf = new Float32Array(N);
for (let i = 0; i < N; i++) sdf[i] = mask[i] ? dIn[i] - 0.5 : -(dOut[i] - 0.5);

// --- apron heights: diffuse the edge heights outward, decaying to a base level
const BASE = 880;
function hash2(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vn(x, y) { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), w = fy * fy * (3 - 2 * fy);
  return (hash2(xi, yi) * (1 - u) + hash2(xi + 1, yi) * u) * (1 - w) + (hash2(xi, yi + 1) * (1 - u) + hash2(xi + 1, yi + 1) * u) * w; }
function ridged(x, y) {
  // domain-warped, per-octave rotated ridged noise (no grid artefacts)
  const wx0 = x + 30 * (vn(x / 90 + 5, y / 90) - 0.5), wy0 = y + 30 * (vn(x / 90, y / 90 + 9) - 0.5);
  let s = 0, a = 0.55, f = 1 / 55, t = 0;
  for (let o = 0; o < 4; o++) { const an = 0.7 + o * 1.3, c = Math.cos(an), sn = Math.sin(an); const u = (wx0 * c - wy0 * sn) * f, v = (wx0 * sn + wy0 * c) * f;
    const g = (vn(u, v) + vn(u * 1.01 + 0.5, v * 0.99 + 0.5)) / 2; s += a * (1 - Math.abs(g * 2 - 1)) ** 2; t += a; a *= 0.5; f *= 2.05; }
  return s / t;
}
const hx = Float32Array.from(h);
{
  // push-pull style fill: iterative averaging of unknown cells, coarse to fine via repeated passes on a 4x downsample
  const known = (i) => mask[i] && sdf[i] < 6; // edge ring heights
  const F = 4, w4 = W / F, h4 = H / F, small = new Float32Array(w4 * h4), sk = new Uint8Array(w4 * h4);
  for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) {
    let s = 0, n = 0; for (let dy = 0; dy < F; dy++) for (let dx = 0; dx < F; dx++) { const i = (y * F + dy) * W + x * F + dx; if (known(i)) { s += h[i]; n++; } }
    if (n) { small[y * w4 + x] = s / n; sk[y * w4 + x] = 1; } else small[y * w4 + x] = BASE + 400;
  }
  for (let it = 0; it < 900; it++) {
    for (let y = 1; y < h4 - 1; y++) for (let x = 1; x < w4 - 1; x++) {
      const i = y * w4 + x; if (sk[i]) continue;
      small[i] = 0.25 * (small[i - 1] + small[i + 1] + small[i - w4] + small[i + w4]);
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (mask[i]) continue;
    const fx = Math.min(w4 - 1.001, Math.max(0, x / F - 0.5)), fy = Math.min(h4 - 1.001, Math.max(0, y / F - 0.5));
    const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0;
    const s = small[y0 * w4 + x0] * (1 - tx) * (1 - ty) + small[y0 * w4 + x0 + 1] * tx * (1 - ty) + small[(y0 + 1) * w4 + x0] * (1 - tx) * ty + small[(y0 + 1) * w4 + x0 + 1] * tx * ty;
    const d = -sdf[i];
    // blend from the real DEM margin (first ~5 px outside are still valid DEM) into the diffused field
    const real = h[i] > 300 ? h[i] : s;
    const t = Math.min(1, Math.max(0, (d - 2) / 4));
    let v = real * (1 - t) + s * t;
    // the surrounding range: keeps the edge heights, folded by ridged noise, slowly sinking to the plaza
    const n = ridged(x, y);
    const k = 0.35 + 0.65 * Math.exp(-Math.max(0, d - 12) / 170);
    const amp = Math.min(1, d / 25);
    v = BASE + (v - BASE) * k * (1 - amp * 0.3 + amp * 0.5 * n);
    // a white range of its own around the valley, higher where the valley's own ridges are high
    const rise = Math.min(1, Math.max(0, (d - 4) / 30)) * (0.45 + 0.55 * Math.exp(-Math.max(0, d - 30) / 150));
    v += rise * (450 + 0.45 * Math.max(0, s - 1300)) * (n * 1.5);
    hx[i] = Math.max(BASE - 40, v);
  }
}

{
  const blur = (a, r) => { const t = new Float32Array(N); for (let y = 0; y < H; y++) { let acc = 0; for (let x = -r; x <= r; x++) acc += a[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t[y * W + x] = acc / (2 * r + 1); acc += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
    const u = new Float32Array(N); for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += t[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { u[y * W + x] = acc / (2 * r + 1); acc += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } } return u; };
  let b = blur(hx, 3); b = blur(b, 3);
  for (let i = 0; i < N; i++) if (!mask[i]) { const d = -sdf[i]; const w = Math.min(1, Math.max(0, (d - 5) / 10)); hx[i] = hx[i] * (1 - w) + b[i] * w; }
}
// --- detail field (0 broad, 1 fine) for shard density
const det = new Float32Array(N);
for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
  const i = y * W + x;
  if (!mask[i]) { det[i] = sdf[i] > -14 ? 0.9 : 0; continue; }
  let diff = 0; const c = cls2[i];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (cls2[i + dy * W + dx] !== c) diff++;
  let v = Math.min(1, diff / 8) * 0.55 + Math.min(1, slope[i] / 1.0) * 0.35;
  if (c === 8 || c === 9) v = 1;
  if (riv[i] > 0 || vill[i] > 0.5) v = 1;
  if (sdf[i] < 10) v = Math.max(v, 0.9);
  det[i] = v;
}
// smooth detail
for (let pass = 0; pass < 3; pass++) { const t = Float32Array.from(det); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; det[i] = t[i] >= 1 ? 1 : Math.max(t[i] * 0.6, (t[i] * 4 + t[i - 1] + t[i + 1] + t[i - W] + t[i + W]) / 8); } }

// --- write
const hm = Buffer.alloc(N * 4), ax = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  const dm = Math.round(Math.max(0, hx[i]) * 10);
  hm[i * 4] = dm >> 8; hm[i * 4 + 1] = dm & 255; hm[i * 4 + 2] = cls2[i]; hm[i * 4 + 3] = 255;
  ax[i * 4] = Math.max(0, Math.min(255, Math.round(128 + sdf[i])));
  ax[i * 4 + 1] = Math.round(Math.min(1, riv[i]) * 255);
  ax[i * 4 + 2] = Math.round(Math.min(1, det[i]) * 255);
  ax[i * 4 + 3] = 255;
}
await sharp(hm, { raw: { width: W, height: H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/hm.webp`);
await sharp(ax, { raw: { width: W, height: H, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/aux.webp`);

if (DBG) {
  const pal = [[0, 0, 0], [140, 200, 90], [190, 200, 110], [30, 90, 60], [230, 200, 80], [200, 120, 60], [160, 150, 170], [250, 250, 250], [40, 90, 220], [220, 80, 50], [70, 130, 70]];
  const dbg = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) { const p = pal[cls2[i]]; dbg[i * 3] = p[0]; dbg[i * 3 + 1] = p[1]; dbg[i * 3 + 2] = p[2]; if (!mask[i]) { const v = Math.round((hx[i] - BASE) / 8); dbg[i * 3] = dbg[i * 3 + 1] = dbg[i * 3 + 2] = Math.max(0, Math.min(255, v)); } }
  await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${DBG}/cls.png`);
  const dd = Buffer.alloc(N); for (let i = 0; i < N; i++) dd[i] = Math.round(det[i] * 255);
  await sharp(dd, { raw: { width: W, height: H, channels: 1 } }).png().toFile(`${DBG}/det.png`);
}
console.log('ok', fs.statSync(`${OUT}/hm.webp`).size, fs.statSync(`${OUT}/aux.webp`).size);

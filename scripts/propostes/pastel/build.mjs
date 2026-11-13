// «Pastel» offline preprocessing. Run from the repo root:
//   node scripts/propostes/pastel/build.mjs [debugDir]
// Produces in public/propostes/pastel/data/:
//   height.webp  1280×1024 terrarium heights on the z11 grid, extended outside the territory (sloping away)
//   ground.webp  2560×2048 (z12 grid) R = land class, G = tone, B = evening cast-shadow (255 = lit)
//   rivers.json  river polylines in z11 pixel coords with flow weights
// The orthophoto is used ONLY as information (forest / field / village / rock / water); it is never shipped.
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { PUB, OUT, W11, H11, mosaic, terrarium, lngLatToPx, savePNG, fillPoly } from './lib.mjs';

const DBG = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });

// Sun: evening, from the west-south-west, low.
export const SUN_AZ = 262, SUN_EL = 17; // degrees (azimuth clockwise from north)
const PX_M = 56.4; // metres per z11 pixel at this latitude

console.time('dem');
const H = terrarium(await mosaic('dem', 11));
const inset = terrarium(await mosaic('inset', 11));
const W = W11, Hh = H11;
const inside = new Uint8Array(W * Hh);
for (let i = 0; i < W * Hh; i++) inside[i] = inset[i] > 1 ? 1 : 0;
// close interior holes of the mask (the inset is cut along internal borders, e.g. around Llívia)
{
  const reach = new Uint8Array(W * Hh); const st = [];
  for (let x = 0; x < W; x++) { st.push(x, (Hh - 1) * W + x); }
  for (let y = 0; y < Hh; y++) { st.push(y * W, y * W + W - 1); }
  while (st.length) {
    const i = st.pop(); if (reach[i] || inside[i]) continue; reach[i] = 1;
    const x = i % W, y = (i / W) | 0;
    if (x > 0) st.push(i - 1); if (x < W - 1) st.push(i + 1); if (y > 0) st.push(i - W); if (y < Hh - 1) st.push(i + W);
  }
  for (let i = 0; i < W * Hh; i++) if (!reach[i] && !inside[i]) inside[i] = 1;
}
console.timeEnd('dem');

// ---- 1. Extend heights outside the outline: nearest inside value, falling away with distance, smoothed.
const dist = new Float32Array(W * Hh).fill(1e9);
const src = new Int32Array(W * Hh).fill(-1);
for (let i = 0; i < W * Hh; i++) if (inside[i]) { dist[i] = 0; src[i] = i; }
// two-pass chamfer propagating the nearest source
const relax = (i, j, c) => { if (dist[j] + c < dist[i]) { dist[i] = dist[j] + c; src[i] = src[j]; } };
for (let it = 0; it < 2; it++) {
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x > 0) relax(i, i - 1, 1);
    if (y > 0) { relax(i, i - W, 1); if (x > 0) relax(i, i - W - 1, 1.414); if (x < W - 1) relax(i, i - W + 1, 1.414); }
  }
  for (let y = Hh - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (x < W - 1) relax(i, i + 1, 1);
    if (y < Hh - 1) { relax(i, i + W, 1); if (x < W - 1) relax(i, i + W + 1, 1.414); if (x > 0) relax(i, i + W - 1, 1.414); }
  }
}
// The DEM keeps real data for ~6 px outside the outline: use it where present. Further out the land runs on
// as soft synthetic hills (nearest inside height, heavily smoothed, plus gentle noise), so the drawing can
// dissolve into the paper instead of ending at a cliff.
const vn = (x, y, sd) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, h = (a, b) => { let t = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(sd, 1442695041); t = Math.imul(t ^ (t >>> 13), 1274126177); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; }; const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy); return (h(xi, yi) * (1 - sx) + h(xi + 1, yi) * sx) * (1 - sy) + (h(xi, yi + 1) * (1 - sx) + h(xi + 1, yi + 1) * sx) * sy; };
const hx = new Float32Array(W * Hh);
for (let i = 0; i < W * Hh; i++) {
  if (inside[i]) { hx[i] = H[i]; continue; }
  const near = H[src[i]] || 1000;
  hx[i] = H[i] > 300 && dist[i] < 5 ? H[i] : near;
}
// smooth outside only (keeps inside exact); more smoothing further out
for (let pass = 0; pass < 40; pass++) {
  const t = hx.slice();
  for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (inside[i] || dist[i] < 2 || pass > dist[i] * 1.5) continue;
    hx[i] = (t[i] * 4 + t[i - 1] + t[i + 1] + t[i - W] + t[i + W]) / 8;
  }
}
for (let i = 0; i < W * Hh; i++) {
  if (inside[i]) continue;
  const x = i % W, y = (i / W) | 0, d = dist[i];
  const k = Math.min(1, Math.max(0, (d - 4) / 30));
  const hills = (vn(x / 34, y / 34, 1) * 0.6 + vn(x / 13, y / 13, 2) * 0.3 + vn(x / 6, y / 6, 3) * 0.1 - 0.5) * 700;
  hx[i] = hx[i] * (1 - k * 0.35) + 1650 * k * 0.35 + hills * k;
}
{
  const buf = Buffer.alloc(W * Hh * 3);
  for (let i = 0; i < W * Hh; i++) {
    const v = Math.round(hx[i]) + 32768;
    buf[i * 3] = v >> 8; buf[i * 3 + 1] = v & 255; buf[i * 3 + 2] = inside[i] ? 0 : Math.min(255, Math.round(dist[i] * 4));
  }
  await sharp(buf, { raw: { width: W, height: Hh, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'height.webp'));
}

// ---- helpers on the extended DEM
const hAt = (x, y) => {
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(Hh - 1.001, y));
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return (hx[i] * (1 - fx) + hx[i + 1] * fx) * (1 - fy) + (hx[i + W] * (1 - fx) + hx[i + W + 1] * fx) * fy;
};

// ---- 2. Orthophoto at z12, normalised per source (ICGC = baixa, IGN = alta).
console.time('ortho');
const Z = 2, W2 = W * Z, H2 = Hh * Z, N2 = W2 * H2;
const ortho = (await mosaic('imagery', 12)).data;
const muni = JSON.parse(fs.readFileSync(path.join(PUB, 'data/municipalities.geojson'), 'utf8'));
const secCv = createCanvas(W2, H2), sctx = secCv.getContext('2d');
sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W2, H2);
for (const f of muni.features) {
  sctx.fillStyle = f.properties.sector === 'alta' ? '#ff0000' : '#00ff00';
  fillPoly(sctx, f.geometry, (lng, lat) => lngLatToPx(lng, lat, 12));
}
const sec = sctx.getImageData(0, 0, W2, H2).data;
const side = new Uint8Array(N2); // 1 = ICGC (baixa), 2 = IGN (alta)
for (let i = 0; i < N2; i++) side[i] = sec[i * 4 + 1] > 128 ? 1 : sec[i * 4] > 128 ? 2 : 0;
// stats per side over valid pixels
const stats = [null, { s: [0, 0, 0], q: [0, 0, 0], n: 0 }, { s: [0, 0, 0], q: [0, 0, 0], n: 0 }];
for (let i = 0; i < N2; i++) {
  const sd = side[i]; if (!sd || ortho[i * 4 + 3] < 200) continue;
  const st = stats[sd];
  for (let c = 0; c < 3; c++) { const v = ortho[i * 4 + c]; st.s[c] += v; st.q[c] += v * v; }
  st.n++;
}
for (const st of stats.slice(1)) {
  st.m = st.s.map((v) => v / st.n);
  st.sd = st.q.map((v, c) => Math.sqrt(v / st.n - st.m[c] ** 2));
}
console.log('ortho stats', stats.slice(1).map((s) => [s.m.map(Math.round), s.sd.map(Math.round)]));
// normalised channels (z-scores per channel per side) and z-scored luminance
const nr = new Float32Array(N2), ng = new Float32Array(N2), nb = new Float32Array(N2), valid = new Uint8Array(N2);
for (let i = 0; i < N2; i++) {
  let sd = side[i];
  if (ortho[i * 4 + 3] < 200) continue;
  if (!sd) { // pixel outside every municipality but with imagery: pick by latitude of row
    sd = 1;
  }
  const st = stats[sd];
  nr[i] = (ortho[i * 4] - st.m[0]) / st.sd[0];
  ng[i] = (ortho[i * 4 + 1] - st.m[1]) / st.sd[1];
  nb[i] = (ortho[i * 4 + 2] - st.m[2]) / st.sd[2];
  valid[i] = 1;
}
console.timeEnd('ortho');

// ---- 3. Slope and classes on the z12 grid.
const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features;
const urbanCv = createCanvas(W2, H2), uctx = urbanCv.getContext('2d');
uctx.fillStyle = '#000'; uctx.fillRect(0, 0, W2, H2);
for (const f of places) {
  const p = f.properties; const [x, y] = lngLatToPx(...f.geometry.coordinates, 12);
  const r = p.name === 'Puigcerdà' ? 22 : p.name === 'Font-romeu' ? 16 : p.priority >= 3 ? 11 : p.kind === 'village' ? 6 : p.kind === 'town' ? 14 : 3.5;
  const g = uctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#fff'); g.addColorStop(1, '#000');
  uctx.fillStyle = g; uctx.globalCompositeOperation = 'lighten';
  uctx.beginPath(); uctx.arc(x, y, r, 0, Math.PI * 2); uctx.fill();
}
const urb = uctx.getImageData(0, 0, W2, H2).data;

const CLASS = { OUT: 0, MEADOW: 1, FOREST: 2, ROCK: 3, URBAN: 4, WATER: 5, ALPINE: 6, CROP: 7 };
const cls = new Uint8Array(N2), tone = new Uint8Array(N2);
const lum = new Float32Array(N2);
for (let i = 0; i < N2; i++) lum[i] = 0.3 * nr[i] + 0.55 * ng[i] + 0.15 * nb[i];
// local mean of lum (box 9) to tell texture
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x;
  const gx = x / Z, gy = y / Z;
  const ins = inside[(gy | 0) * W + (gx | 0)];
  if (!ins) { cls[i] = 0; continue; }
  if (!valid[i]) { cls[i] = CLASS.MEADOW; tone[i] = 128; continue; }
  const h = hAt(gx, gy);
  const dzx = (hAt(gx + 0.5, gy) - hAt(gx - 0.5, gy)) / PX_M, dzy = (hAt(gx, gy + 0.5) - hAt(gx, gy - 0.5)) / PX_M;
  const slope = Math.atan(Math.hypot(dzx, dzy)) * 180 / Math.PI;
  const L = lum[i];
  const sat = Math.hypot(nr[i] - ng[i], ng[i] - nb[i]);
  const greenness = ng[i] - (nr[i] + nb[i]) / 2;
  const warm = nr[i] - nb[i];
  const u = urb[i * 4] / 255;
  const blueish = nb[i] - ng[i];
  let c;
  if (L < -1.25 && blueish > -0.15 && slope < 9 && h > 1100) c = CLASS.WATER;
  else if (u > 0.25 && L > -0.55 && greenness < 0.35) c = CLASS.URBAN;
  else if (L < -0.42 && h < 2380 && !(slope > 38 && L > -0.8)) c = CLASS.FOREST;
  else if ((h > 2300 && L > 0.75 && sat < 1.0) || (slope > 38 && L > 0.2) || (h > 2650 && L > 0.1)) c = CLASS.ROCK;
  else if (h > 1950) c = CLASS.ALPINE;
  else if (warm > 0.55 && h < 1500 && slope < 10) c = CLASS.CROP;
  else c = CLASS.MEADOW;
  cls[i] = c;
  // tone: meadow/crop → golden-ness; forest → density; alpine/rock → brightness
  let t;
  if (c === CLASS.FOREST) t = (-0.42 - L) / 1.4;
  else if (c === CLASS.MEADOW || c === CLASS.CROP) t = 0.5 + (warm - greenness) * 0.28;
  else t = 0.5 + L * 0.3;
  tone[i] = Math.max(0, Math.min(255, Math.round(t * 255)));
}
// the Estany de Puigcerdà is too small for the classifier: paint it in
{
  const [ex, ey] = lngLatToPx(1.9258, 42.4338, 12);
  for (let dy = -4; dy <= 4; dy++) for (let dx = -5; dx <= 5; dx++) if ((dx / 5) ** 2 + (dy / 3.6) ** 2 < 1) cls[Math.round(ey + dy) * W2 + Math.round(ex + dx)] = CLASS.WATER;
}
// median-ish cleanup: majority filter 3×3 on classes (removes salt noise, compresses better)
{
  const t = cls.slice();
  const cnt = new Uint8Array(8);
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const i = y * W2 + x; if (!t[i]) continue;
    cnt.fill(0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[t[i + dy * W2 + dx]]++;
    let best = t[i], bn = cnt[best];
    for (let k = 1; k < 8; k++) if (cnt[k] > bn + 1) { best = k; bn = cnt[k]; }
    cls[i] = best;
  }
}
// drop specks of "water" (dark shadows misread as water): keep only real lakes
{
  const seen = new Uint8Array(N2);
  for (let i0 = 0; i0 < N2; i0++) {
    if (cls[i0] !== CLASS.WATER || seen[i0]) continue;
    const comp = [i0], st = [i0]; seen[i0] = 1;
    while (st.length) {
      const i = st.pop(), x = i % W2, y = (i / W2) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < W2 - 1 ? i + 1 : -1, y > 0 ? i - W2 : -1, y < H2 - 1 ? i + W2 : -1]) {
        if (j >= 0 && !seen[j] && cls[j] === CLASS.WATER) { seen[j] = 1; comp.push(j); st.push(j); }
      }
    }
    if (comp.length < 14) for (const i of comp) cls[i] = CLASS.FOREST;
  }
}
// tone: quantise to 16 levels after a light blur (compressibility; strokes add their own variation)
{
  const t = new Float32Array(N2);
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const i = y * W2 + x; let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += tone[i + dy * W2 + dx];
    t[i] = s / 9;
  }
  for (let i = 0; i < N2; i++) tone[i] = Math.min(255, Math.round(t[i] / 16) * 16 + 8);
}

// ---- 4. Evening cast shadows with soft penumbra (on z12 grid, marching the z11 DEM).
console.time('shadow');
const az = (SUN_AZ * Math.PI) / 180, el = (SUN_EL * Math.PI) / 180;
const sdx = Math.sin(az), sdy = -Math.cos(az); // toward the sun, in grid coords (y grows south)
const tanEl = Math.tan(el);
const shadow = new Uint8Array(N2);
const HMAX = 2950;
for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
  const i = y * W2 + x;
  const gx = x / Z, gy = y / Z;
  if (dist[(gy | 0) * W + (gx | 0)] > 40) { shadow[i] = 255; continue; }
  const h0 = hAt(gx, gy) + 3;
  let minK = 1;
  for (let s = 0.75; s < 400; s += 0.5 + s * 0.02) {
    const rh = h0 + s * PX_M * tanEl;
    if (rh > HMAX) break;
    const th = hAt(gx + sdx * s, gy + sdy * s);
    const k = (rh - th) / (s * PX_M * 0.06 + 25); // penumbra widens with distance
    if (k < minK) { minK = k; if (minK <= -1) break; }
  }
  const lit = Math.max(0, Math.min(1, 0.5 + minK * 0.5));
  shadow[i] = Math.round(lit * 255);
}
console.timeEnd('shadow');

{
  const buf = Buffer.alloc(N2 * 3);
  for (let i = 0; i < N2; i++) { buf[i * 3] = cls[i]; buf[i * 3 + 1] = cls[i] ? tone[i] : 0; buf[i * 3 + 2] = Math.round(shadow[i] / 16) * 16 + (shadow[i] > 247 ? 15 : 0); }
  for (let i = 0; i < N2; i++) if (buf[i * 3 + 2] > 255) buf[i * 3 + 2] = 255;
  await sharp(buf, { raw: { width: W2, height: H2, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'ground.webp'));
}

// ---- 5. Rivers: priority-flood fill + D8 flow accumulation on the z11 grid (inside only).
console.time('rivers');
const N = W * Hh;
const filled = Float32Array.from(hx);
const done = new Uint8Array(N);
// binary heap
const heap = []; const push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (filled[heap[p]] <= filled[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && filled[heap[l]] < filled[heap[m]]) m = l; if (r < heap.length && filled[heap[r]] < filled[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
// seeds: inside cells adjacent to outside
for (let y = 1; y < Hh - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = y * W + x; if (!inside[i]) continue;
  if (D8.some(([dx, dy]) => !inside[i + dy * W + dx])) { done[i] = 1; push(i); }
}
const order = [];
while (heap.length) {
  const i = pop(); order.push(i);
  const x = i % W, y = (i / W) | 0;
  for (const [dx, dy] of D8) {
    const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= Hh) continue;
    const j = ny * W + nx; if (done[j] || !inside[j]) continue;
    done[j] = 1; filled[j] = Math.max(filled[j], filled[i] + 0.01); push(j);
  }
}
const down = new Int32Array(N).fill(-1);
for (const i of order) {
  const x = i % W, y = (i / W) | 0; let best = -1, bd = 0;
  for (const [dx, dy] of D8) {
    const j = (y + dy) * W + x + dx; if (!inside[j]) { if (best < 0) { best = -2; } continue; }
    const drop = (filled[i] - filled[j]) / Math.hypot(dx, dy);
    if (drop > bd) { bd = drop; best = j; }
  }
  down[i] = best;
}
const acc = new Float32Array(N);
for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; acc[i] += 1; if (down[i] >= 0) acc[down[i]] += acc[i]; }
// trace streams from heads (cells above threshold whose upstream has none above threshold)
const TH = 700;
const hasUp = new Uint8Array(N);
for (const i of order) if (acc[i] >= TH && down[i] >= 0) hasUp[down[i]] = 1;
const used = new Uint8Array(N);
const rivers = [];
const heads = order.filter((i) => acc[i] >= TH && !hasUp[i]).sort((a, b) => filled[b] - filled[a]);
for (const h0 of heads) {
  const pts = []; let i = h0, joined = false;
  while (i >= 0) {
    pts.push([i % W + 0.5, ((i / W) | 0) + 0.5, Math.round(acc[i])]);
    if (used[i]) { joined = true; break; }
    used[i] = 1; i = down[i];
  }
  if (pts.length > 4) rivers.push(pts);
}
// Chaikin smoothing ×2, keep flow
const chaikin = (p) => { const o = [p[0]]; for (let k = 0; k < p.length - 1; k++) { const a = p[k], b = p[k + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]); } o.push(p[p.length - 1]); return o; };
const out = rivers.map((r) => chaikin(chaikin(r)).filter((_, k, arr) => k % 3 === 0 || k === arr.length - 1).map(([x, y, a]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10, a]));
fs.writeFileSync(path.join(OUT, 'rivers.json'), JSON.stringify(out));
console.log('rivers', out.length, 'max acc', acc.reduce((a, b) => Math.max(a, b), 0));
console.timeEnd('rivers');

// ---- debug images
if (DBG) {
  const pal = [[0, 0, 0], [140, 200, 90], [30, 85, 70], [190, 170, 150], [200, 70, 60], [40, 90, 200], [190, 200, 120], [230, 200, 100]];
  const im = new Uint8ClampedArray(N2 * 4);
  for (let i = 0; i < N2; i++) { const p = pal[cls[i]]; const s = 0.5 + 0.5 * shadow[i] / 255; im[i * 4] = p[0] * s; im[i * 4 + 1] = p[1] * s; im[i * 4 + 2] = p[2] * s; im[i * 4 + 3] = 255; }
  for (const r of out) for (const [x, y, a] of r) { const i = Math.round(y * 2) * W2 + Math.round(x * 2); if (a > 2000) { im[i * 4] = 0; im[i * 4 + 1] = 200; im[i * 4 + 2] = 255; } }
  savePNG(path.join(DBG, 'classes.png'), W2, H2, im);
}

// «Pinzellades» bake: turns the DEM + orthophoto into a list of brush strokes.
//
//   node scripts/propostes/tracos/bake.mjs [debugDir]
//
// Output (public/propostes/tracos/):
//   strokes.bin  header + 16 bytes per stroke (see `pack`)
//   height.png   640x512, R/G = elevation (m*20, hi/lo), B = inside mask
// The photo is only read as information (what grows where, which way the fields run);
// every colour that ends up in a stroke comes from the palette below.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { mosaic, elevations, blur, bil, rng, png, MW as W, MH as H, lngToPx, latToPx, OUT, ROOT } from './lib.mjs';

const DBG = process.argv[2];
const MPP = 56.4, KM = MPP / 1000, EX = 2.6;          // metres per z11 px, km per px, vertical exaggeration
const SUN_AZ = (168 * Math.PI) / 180, SUN_EL = (36 * Math.PI) / 180;   // late-morning sun from the south: the solana glows, the obaga stays blue
const SUN = [Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ) * Math.cos(SUN_EL)]; // x east, y up, z south
const R = rng(20261112);
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const N = W * H;

// ───────────────────────────── 1. terrain ─────────────────────────────
const demRaw = elevations(await mosaic('dem', 11));
const insRaw = elevations(await mosaic('inset', 11));
const inside = new Uint8Array(N);
for (let i = 0; i < N; i++) inside[i] = insRaw[i] > 0 ? 1 : 0;
// the mask has pinholes and a seam around the Llívia enclave: anything not connected to the outer sea is land
{
  const sea = new Uint8Array(N), stack = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const i = stack.pop();
    if (sea[i] || inside[i]) continue;
    sea[i] = 1;
    const x = i % W;
    if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1); if (i >= W) stack.push(i - W); if (i < N - W) stack.push(i + W);
  }
  let holes = 0;
  for (let i = 0; i < N; i++) if (!sea[i] && !inside[i]) { inside[i] = 1; holes++; }
  console.log('mask holes filled:', holes, 'px');
}

// chamfer distance (px) to the set where src[i] != 0, plus the nearest source index
function distanceTo(src) {
  const d = new Float32Array(N).fill(1e9), near = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (src[i]) { d[i] = 0; near[i] = i; }
  const relax = (i, j, w) => { if (d[j] + w < d[i]) { d[i] = d[j] + w; near[i] = near[j]; } };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x > 0) relax(i, i - 1, 1);
    if (y > 0) { relax(i, i - W, 1); if (x > 0) relax(i, i - W - 1, 1.4142); if (x < W - 1) relax(i, i - W + 1, 1.4142); }
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (x < W - 1) relax(i, i + 1, 1);
    if (y < H - 1) { relax(i, i + W, 1); if (x < W - 1) relax(i, i + W + 1, 1.4142); if (x > 0) relax(i, i + W - 1, 1.4142); }
  }
  return { d, near };
}
const out = distanceTo(inside);                       // distance from outside px to the island
const outside = new Uint8Array(N); for (let i = 0; i < N; i++) outside[i] = inside[i] ? 0 : 1;
const inn = distanceTo(outside);                      // distance from inside px to the edge
// elevation everywhere: real where the DEM has it, else the nearest inside value
const dem = new Float32Array(N);
for (let i = 0; i < N; i++) dem[i] = demRaw[i] > 0 ? demRaw[i] : demRaw[out.near[i]];
const demS = blur(dem, W, H, 2, 2);                   // ~170 m: landform
const demB = blur(dem, W, H, 7, 2);                   // ~500 m: big masses
log('terrain loaded');

function gradients(e) {
  const gx = new Float32Array(N), gy = new Float32Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    gx[i] = (e[i + 1] - e[i - 1]) / (2 * MPP);
    gy[i] = (e[i + W] - e[i - W]) / (2 * MPP);
  }
  return { gx, gy };
}
const gS = gradients(demS), gB = gradients(demB), gR = gradients(dem);
const slope = new Float32Array(N);                    // degrees, real (not exaggerated)
const lightRaw = new Float32Array(N);
for (let i = 0; i < N; i++) {
  slope[i] = (Math.atan(Math.hypot(gS.gx[i], gS.gy[i])) * 180) / Math.PI;
  const nx = -gS.gx[i] * EX, nz = -gS.gy[i] * EX, l = Math.hypot(nx, 1, nz);
  lightRaw[i] = Math.max(0, (nx * SUN[0] + SUN[1] + nz * SUN[2]) / l);
}
// cast shadows: march towards the sun over the exaggerated relief
{
  const hx = SUN[0] / Math.hypot(SUN[0], SUN[2]), hz = SUN[2] / Math.hypot(SUN[0], SUN[2]);
  const rise = (Math.tan(SUN_EL) * MPP) / EX;         // real metres the ray gains per px
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!inside[i] && out.d[i] > 50) continue;
    const e0 = dem[i] + 12;
    for (let t = 2; t < 140; t += 1.5) {
      const sx = x + hx * t, sy = y + hz * t;
      if (sx < 1 || sy < 1 || sx > W - 2 || sy > H - 2) break;
      const j = (sy | 0) * W + (sx | 0);
      if (!inside[j]) continue;
      if (dem[j] > e0 + rise * t) { lightRaw[i] *= 0.15; break; }
    }
  }
}
// a few cloud shadows drifting over the land: big, simple, violet shapes
{
  const RC = rng(77), blobs = [];
  while (blobs.length < 9) {
    const x = 300 + RC() * 760, y = 160 + RC() * 600;
    if (!inside[(y | 0) * W + (x | 0)]) continue;
    if (Math.hypot(x - 760, y - 450) < 120) continue;             // keep the heart of the plain in the sun
    blobs.push({ x, y, a: 55 + RC() * 55, b: 26 + RC() * 26 });
  }
  const wob = blur(Float32Array.from({ length: N }, () => RC() - 0.5), W, H, 9, 2);
  const cs = Math.cos(0.35), sn = Math.sin(0.35);
  for (const b of blobs) for (let y = Math.max(0, (b.y - 130) | 0); y < Math.min(H, b.y + 130); y++) for (let x = Math.max(0, (b.x - 130) | 0); x < Math.min(W, b.x + 130); x++) {
    const dx = x - b.x, dy = y - b.y, u = (dx * cs + dy * sn) / b.a, v = (-dx * sn + dy * cs) / b.b;
    const d = Math.hypot(u, v) + wob[y * W + x] * 9;
    if (d < 1.1) lightRaw[y * W + x] *= 1 - 0.6 * sstep(1.1, 0.8, d);
  }
}
const light = blur(lightRaw, W, H, 1, 2);
// convexity (ridges positive, gullies negative), in metres over ~170 m
const curv = new Float32Array(N);
for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
  const i = y * W + x;
  curv[i] = demS[i] - (demS[i - 3] + demS[i + 3] + demS[i - 3 * W] + demS[i + 3 * W]) / 4;
}
// form shading: gullies a touch darker, crests a touch lighter
for (let i = 0; i < N; i++) light[i] = clamp(light[i] + clamp(curv[i] / 90, -0.1, 0.07), 0, 1);
log('light + shadows');

// ───────────────────────────── 2. photo as information ─────────────────────────────
// sector raster (the two halves of the photo come from different flights, so each is normalised alone)
const sector = new Uint8Array(N);                     // 1 = baixa (south), 2 = alta (north)
{
  const cv = createCanvas(W, H), cx = cv.getContext('2d');
  const geo = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/municipalities.geojson'), 'utf8'));
  for (const f of geo.features) {
    cx.fillStyle = f.properties.sector === 'alta' ? '#ff0000' : '#00ff00';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      cx.beginPath();
      for (const ring of poly) { ring.forEach(([lng, lat], k) => (k ? cx.lineTo(lngToPx(lng), latToPx(lat)) : cx.moveTo(lngToPx(lng), latToPx(lat)))); cx.closePath(); }
      cx.fill('evenodd');
    }
  }
  const d = cx.getImageData(0, 0, W, H).data;
  for (let i = 0; i < N; i++) sector[i] = d[i * 4] > 127 ? 2 : d[i * 4 + 1] > 127 ? 1 : 0;
  // fill gaps with the nearest known sector
  const known = new Uint8Array(N); for (let i = 0; i < N; i++) known[i] = sector[i] ? 1 : 0;
  const nearS = distanceTo(known).near;
  for (let i = 0; i < N; i++) if (!sector[i]) sector[i] = sector[nearS[i]];
}
const W2 = W * 2, H2 = H * 2, N2 = W2 * H2;
const lum2 = new Float32Array(N2), grn2 = new Float32Array(N2), wrm2 = new Float32Array(N2);
{
  const ph = await mosaic('imagery', 12);
  for (let i = 0; i < N2; i++) {
    const r = ph.data[i * 4] / 255, g = ph.data[i * 4 + 1] / 255, b = ph.data[i * 4 + 2] / 255;
    lum2[i] = 0.3 * r + 0.59 * g + 0.11 * b; grn2[i] = g - (r + b) / 2; wrm2[i] = r - b;
  }
}
const in2 = (i2) => { const x = (i2 % W2) >> 1, y = ((i2 / W2) | 0) >> 1; return y * W + x; };
// per-sector standardisation
function standardise(a) {
  const s = [0, [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < N2; i++) { const j = in2(i); if (!inside[j]) continue; const q = s[sector[j]]; q[0]++; q[1] += a[i]; q[2] += a[i] * a[i]; }
  const st = [null, 0, 0].map((_, k) => (k ? { m: s[k][1] / s[k][0], sd: Math.sqrt(s[k][2] / s[k][0] - (s[k][1] / s[k][0]) ** 2) } : null));
  const o = new Float32Array(N2);
  for (let i = 0; i < N2; i++) { const j = in2(i); const q = st[sector[j]]; o[i] = inside[j] ? (a[i] - q.m) / q.sd : 0; }
  return o;
}
const Lz2 = standardise(lum2), Gz2 = standardise(grn2), Wz2 = standardise(wrm2);
// texture: local std-dev of luminance (forest canopy is rough, meadow is smooth)
const tex2 = (() => {
  const m = blur(lum2, W2, H2, 2, 1), m2 = blur(lum2.map((v) => v * v), W2, H2, 2, 1);
  const t = new Float32Array(N2);
  for (let i = 0; i < N2; i++) t[i] = Math.sqrt(Math.max(0, m2[i] - m[i] * m[i]));
  return standardise(t);
})();
const down = (a2) => { const o = new Float32Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = (y * 2) * W2 + x * 2; o[y * W + x] = (a2[j] + a2[j + 1] + a2[j + W2] + a2[j + W2 + 1]) / 4; } return o; };
const Lz = blur(down(Lz2), W, H, 1, 1), Gz = blur(down(Gz2), W, H, 1, 1), Wz = blur(down(Wz2), W, H, 1, 1), Tz = blur(down(tex2), W, H, 2, 1);
log('photo features');

// low-frequency noise for loose, hand-made boundaries
const noiseA = blur(Float32Array.from({ length: N }, () => R() - 0.5), W, H, 6, 2).map((v) => v * 14);
const noiseB = blur(Float32Array.from({ length: N }, () => R() - 0.5), W, H, 18, 2).map((v) => v * 40);

// ───────────────────────────── 3. land cover ─────────────────────────────
const C = { OUT: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ROCK: 4, SNOW: 5, ALP: 6, TREES: 7, LAKE: 8 };
const cls = new Uint8Array(N);
const flat = blur(slope, W, H, 3, 1);                 // smoothed slope decides what is "plain"
for (let i = 0; i < N; i++) {
  if (!inside[i]) continue;
  const e = dem[i], s = slope[i], north = -gS.gy[i] > 0 ? Math.min(1, -gS.gy[i] * 3) : Math.max(-1, -gS.gy[i] * 3); // +1 = faces north
  const n1 = noiseA[i], n2 = noiseB[i];
  let c;
  const forestScore = -Lz[i] * 0.85 + Tz[i] * 0.25 + Gz[i] * 0.15 + north * 0.55 + n1 * 0.25
    - sstep(2100, 2380, e + n2 * 120) * 3 - sstep(1150, 1000, e) * 0.6 - sstep(9, 3, flat[i]) * 1.2;
  if (e + n2 * 90 + curv[i] * 6 > 2740 || (e > 2560 && north > 0.3 && curv[i] < -4 + n1 * 6)) c = C.SNOW;
  else if ((e + n2 * 110 > 2380 && (s > 24 + n1 * 8 || Gz[i] < -0.2)) || e + n2 * 100 > 2600 || (s > 37 && e > 1700)) c = C.ROCK;
  else if (forestScore > 0.38) c = C.FOREST;
  else if (flat[i] < 6.5 + n1 * 2 && e < 1720) c = C.FIELD;
  else if (e + n2 * 100 > 2000) c = C.ALP;
  else c = C.MEADOW;
  cls[i] = c;
}
// lakes: flat patches of the raw DEM high up, dark in the photo
{
  const flatPx = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!inside[i]) continue;
    const e = demRaw[i];
    flatPx[i] = Math.abs(demRaw[i + 1] - e) < 0.06 && Math.abs(demRaw[i - 1] - e) < 0.06 && Math.abs(demRaw[i + W] - e) < 0.06 && Math.abs(demRaw[i - W] - e) < 0.06 ? 1 : 0;
  }
  const seen = new Uint8Array(N); let lakes = 0;
  for (let i = 0; i < N; i++) {
    if (!flatPx[i] || seen[i]) continue;
    const comp = [i]; seen[i] = 1; let dark = 0;
    for (let k = 0; k < comp.length; k++) { const c = comp[k]; dark += Lz[c]; for (const n of [c - 1, c + 1, c - W, c + W]) if (flatPx[n] && !seen[n]) { seen[n] = 1; comp.push(n); } }
    if (comp.length >= 10 && dark / comp.length < -0.5) { lakes++; for (const c of comp) { cls[c] = C.LAKE; for (const n of [c - 1, c + 1, c - W, c + W]) if (inside[n]) cls[n] = C.LAKE; } }
  }
  log('lakes', lakes);
}
// majority filter: bigger, simpler masses (twice)
for (let pass = 0; pass < 3; pass++) {
  const src = Uint8Array.from(cls), cnt = new Uint8Array(16);
  for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
    const i = y * W + x;
    if (!inside[i] || src[i] === C.LAKE) continue;
    cnt.fill(0);
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) cnt[src[i + dy * W + dx]]++;
    let best = src[i], bn = cnt[best] + 2;
    for (let c = 1; c < 9; c++) if (c !== C.LAKE && cnt[c] > bn) { bn = cnt[c]; best = c; }
    cls[i] = best;
  }
}

// ───────────────────────────── 4. the plain: field tones + field direction (z12) ─────────────────────────────
// tone = how lush (green) vs how ripe (gold) the photo says a field is, turned into quantiles per sector
const tone2 = blur(Float32Array.from({ length: N2 }, (_, i) => Gz2[i] * 0.6 - Wz2[i] * 0.8), W2, H2, 1, 2);
const dark2 = blur(Lz2, W2, H2, 1, 1);
const toneQ = [null, [], []], darkQ = [null, [], []];
for (let i = 0; i < N2; i += 7) { const j = in2(i); if (cls[j] === C.FIELD) { toneQ[sector[j]].push(tone2[i]); darkQ[sector[j]].push(dark2[i]); } }
for (const q of [toneQ[1], toneQ[2], darkQ[1], darkQ[2]]) q.sort((a, b) => a - b);
const quant = (q, v) => { let lo = 0, hi = q.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (q[m] < v) lo = m + 1; else hi = m; } return lo / Math.max(1, q.length - 1); };
// field direction: structure tensor of the photo luminance
const fdir2 = new Float32Array(N2), fcoh2 = new Float32Array(N2);
{
  const l = blur(lum2, W2, H2, 1, 1);
  const jxx = new Float32Array(N2), jxy = new Float32Array(N2), jyy = new Float32Array(N2);
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const i = y * W2 + x, ix = l[i + 1] - l[i - 1], iy = l[i + W2] - l[i - W2];
    jxx[i] = ix * ix; jxy[i] = ix * iy; jyy[i] = iy * iy;
  }
  const a = blur(jxx, W2, H2, 5, 2), b = blur(jxy, W2, H2, 5, 2), c = blur(jyy, W2, H2, 5, 2);
  for (let i = 0; i < N2; i++) {
    fdir2[i] = 0.5 * Math.atan2(2 * b[i], a[i] - c[i]) + Math.PI / 2;      // along the edges
    fcoh2[i] = Math.hypot(a[i] - c[i], 2 * b[i]) / (a[i] + c[i] + 1e-9);
  }
}
// hedges / riverside trees on the plain: the darkest, greenest tenth
for (let i = 0; i < N; i++) {
  if (cls[i] !== C.FIELD) continue;
  const x = i % W, y = (i / W) | 0, j = y * 2 * W2 + x * 2;
  if (quant(darkQ[sector[i]], dark2[j]) < 0.1 && Gz[i] > -0.3) cls[i] = C.TREES;
}
log('classes + fields');

// ───────────────────────────── 5. rivers (priority-flood drainage) ─────────────────────────────
const acc = new Float32Array(N), flowTo = new Int32Array(N).fill(-1);
{
  const heap = [], key = new Float32Array(N), seen = new Uint8Array(N);
  const push = (i) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (key[heap[p]] <= key[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let m = k; const a = 2 * k + 1, b = a + 1; if (a < heap.length && key[heap[a]] < key[heap[m]]) m = a; if (b < heap.length && key[heap[b]] < key[heap[m]]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (inside[i] && (!inside[i - 1] || !inside[i + 1] || !inside[i - W] || !inside[i + W])) { key[i] = dem[i]; seen[i] = 1; push(i); }
  }
  const order = [];
  while (heap.length) {
    const c = pop(); order.push(c);
    for (const n of [c - 1, c + 1, c - W, c + W, c - W - 1, c - W + 1, c + W - 1, c + W + 1]) {
      if (!inside[n] || seen[n]) continue;
      seen[n] = 1; flowTo[n] = c; key[n] = Math.max(dem[n], key[c]); push(n);
    }
  }
  acc.fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k]; if (flowTo[c] >= 0) acc[flowTo[c]] += acc[c]; }
}
const STREAM = 6500;
log('rivers');

// ───────────────────────────── 6. detail map (where the small strokes go) ─────────────────────────────
const detail = (() => {
  const d = new Float32Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!inside[i]) continue;
    let v = 0;
    if (cls[i] !== cls[i + 1] || cls[i] !== cls[i + W]) v = 1;                                  // edges of masses
    v = Math.max(v, clamp(Math.hypot(light[i + 1] - light[i - 1], light[i + W] - light[i - W]) * 6)); // light/shadow edges
    v = Math.max(v, clamp(Math.abs(curv[i]) / 14));                                             // ridges and gullies
    if (cls[i] === C.FIELD) v = Math.max(v, 0.55);
    if (acc[i] > STREAM) v = 1;
    d[i] = v;
  }
  return blur(d, W, H, 2, 2);
})();

// ───────────────────────────── 7. palette ─────────────────────────────
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c, k = 1) => mix(c, [c[0] * 0.46 + 16, c[1] * 0.55 + 22, Math.min(255, c[2] * 0.82 + 62)], k);   // blue-violet shadow, never grey
// [sun (two variants), half-light (two), shade (two)]
const PAL = {
  [C.MEADOW]: ['#bcd96a', '#9ccb5c', '#74b85c', '#5fae5a', '#4a8a7e', '#44779a'],
  [C.ALP]:    ['#d3dd80', '#b9d272', '#93be6c', '#7fb46a', '#5f908e', '#566f9c'],
  [C.FOREST]: ['#3f8656', '#2f6b4f', '#2a614f', '#1f5546', '#1e4a55', '#253f63'],
  [C.TREES]:  ['#4a9458', '#3a7d52', '#2f6b4f', '#2a614f', '#22505a', '#253f63'],
  [C.ROCK]:   ['#e2dbe8', '#d0c7dd', '#bab2d2', '#aaa4cb', '#8582b6', '#7074ad'],
  [C.SNOW]:   ['#ffffff', '#fffaf0', '#eef1fb', '#e2e9fa', '#b4c2ec', '#9fb0e4'],
  [C.LAKE]:   ['#4f9fe0', '#63aee8', '#4f9fe0', '#3f8fe0', '#3a78c8', '#3a6fbe'],
};
for (const k in PAL) PAL[k] = PAL[k].map(hex);
const FIELD = ['#e8c75e', '#f0e09a', '#c3d968', '#93c95b', '#66b05a'].map(hex);   // ripe gold, straw, young green, lush, deep
const ROOF = ['#b5553a', '#c9694a', '#a44a38', '#d07a52'].map(hex), WALL = ['#f7eed6', '#fff6e0', '#eadcc0'].map(hex);
const WATER = ['#4f9fe0', '#62abe2', '#4592d8', '#a5d2f2'].map(hex);
const FLOWER = ['#f6a3c4', '#ffe066', '#fffbe8', '#c3a6ee', '#ff8f8f'].map(hex);
const CREAM = hex('#fff3c4'), CANVAS = hex('#e9dfc6');

const idx = (px, py) => clamp(py | 0, 0, H - 1) * W + clamp(px | 0, 0, W - 1);
/** Paint colour at a map position. `lift` biases the light (accents go lighter, underpainting darker). */
function colourAt(px, py, lift = 0, jit = 1) {
  let i = idx(px, py);
  if (!inside[i]) i = out.near[i];
  const c = cls[i];
  const L = bil(light, W, H, px, py) + (R() - 0.5) * 0.11 * jit + lift;
  const band = L > 0.5 ? 0 : L > 0.29 ? 1 : 2;
  let col;
  if (c === C.FIELD) {
    const j = clamp((py * 2) | 0, 0, H2 - 1) * W2 + clamp((px * 2) | 0, 0, W2 - 1);
    const q = clamp(quant(toneQ[sector[i]], tone2[j]) + (R() - 0.5) * 0.1 * jit);
    // quantiles → tones: a quarter gold, a tenth straw, the rest greens
    const t = q < 0.24 ? 0 : q < 0.34 ? 1 : q < 0.58 ? 2 : q < 0.84 ? 3 : 4;
    col = FIELD[t];
    if (band === 1) col = shade(col, 0.4); else if (band === 2) col = shade(col, 0.95);
  } else {
    const p = PAL[c] ?? PAL[C.MEADOW];
    col = p[band * 2 + (R() < 0.5 ? 0 : 1)];
    if (R() < 0.22 * jit) col = mix(col, p[clamp(band * 2 + (R() < 0.5 ? -2 : 2), 0, 5) | 0], 0.5);   // paint dragged from the neighbouring tone
  }
  // warm cream on slopes that face the sun squarely
  if (L > 0.86 && c !== C.FOREST && c !== C.LAKE && c !== C.TREES) col = mix(col, CREAM, 0.22 * sstep(0.86, 1, L));
  return { col, band, c, L, i };
}
function jitter(col, amt = 1) {
  const v = 1 + (R() - 0.5) * 0.15 * amt, h = (R() - 0.5) * 18 * amt;
  return [clamp(col[0] * v + h, 0, 255), clamp(col[1] * v + h * 0.2, 0, 255), clamp(col[2] * v - h * 0.8, 0, 255)];
}

// ───────────────────────────── 8. direction field ─────────────────────────────
/** Stroke direction (radians, in the x-east / z-south plane) at a map position. */
function directionAt(px, py, big) {
  const i = idx(px, py), g = big ? gB : gS;
  const gx = g.gx[i], gy = g.gy[i], sl = Math.hypot(gx, gy);
  const c = cls[i];
  let a;
  const contour = Math.atan2(gx, -gy);                 // perpendicular to the fall line
  const fall = Math.atan2(gy, gx);
  if ((c === C.ROCK || c === C.SNOW) && !big) a = R() < 0.7 ? fall : contour;   // rock faces and couloirs run downhill
  else {
    const j = clamp((py * 2) | 0, 0, H2 - 1) * W2 + clamp((px * 2) | 0, 0, W2 - 1);
    const w = sstep(0.05, 0.16, sl);                   // ≈ 3°…9°
    const fa = fcoh2[j] > 0.12 ? fdir2[j] : 0.25;      // fields; default: along the valley
    // blend in double-angle space
    const x = Math.cos(2 * contour) * w + Math.cos(2 * fa) * (1 - w), y = Math.sin(2 * contour) * w + Math.sin(2 * fa) * (1 - w);
    a = 0.5 * Math.atan2(y, x);
  }
  return a + (R() - 0.5) * (big ? 0.5 : 0.36);
}

// ───────────────────────────── 9. progressive Poisson-disc sampling ─────────────────────────────
/** Dart throwing with a shrinking radius: any prefix of the result is itself evenly spread. `scale(px,py)` ≥ 1 thins it locally (Infinity = nowhere). */
function progressive(rMin, scale, rounds = 7, effort = 9) {
  const cell = rMin, gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  const grid = new Int32Array(gw * gh).fill(-1), pts = [];
  // bounding box of the domain
  for (let k = rounds - 1; k >= 0; k--) {
    const Rk = rMin * 2 ** (k / 2);
    const darts = Math.round(((W * H * 0.42) / (Rk * Rk)) * (k === 0 ? effort * 2.2 : effort));
    for (let d = 0; d < darts; d++) {
      const px = 150 + R() * 1000, py = 120 + R() * 780;   // the island's box (z11 px), with margin
      const s = scale(px, py);
      if (!(s < 50)) continue;
      const rr = Rk * s, gx = (px / cell) | 0, gy = (py / cell) | 0, reach = Math.ceil(rr / cell);
      let ok = true;
      for (let yy = Math.max(0, gy - reach); ok && yy <= Math.min(gh - 1, gy + reach); yy++) for (let xx = Math.max(0, gx - reach); xx <= Math.min(gw - 1, gx + reach); xx++) {
        const q = grid[yy * gw + xx];
        if (q >= 0 && (pts[q * 2] - px) ** 2 + (pts[q * 2 + 1] - py) ** 2 < rr * rr) { ok = false; break; }
      }
      if (!ok) continue;
      if (grid[gy * gw + gx] >= 0) continue;
      grid[gy * gw + gx] = pts.length / 2; pts.push(px, py);
    }
  }
  return pts;
}

// ───────────────────────────── 10. strokes ─────────────────────────────
const LEN_UNIT = [3.4 / 255, 1.3 / 255, 0.6 / 255, 0.6 / 255];   // km per byte, per layer (kept in sync with main.js)
const WID_UNIT = [1.3 / 255, 0.6 / 255, 0.3 / 255, 0.3 / 255];
const SHAPE = { LONG: 0, DAB: 1, DRY: 2, COMMA: 3, FLAT: 4, DOT: 5, FIR: 6, WASH: 7 };
const layers = [[], [], [], []];
/** Queue a stroke. px/py in z11 px; len/wid in km; yaw radians; rank fraction 0..1 (small = survives far away). */
function add(layer, s) { layers[layer].push(s); }
function normalAt(px, py, big) {
  const i = idx(px, py), g = big ? gB : gS;
  const nx = -g.gx[i] * EX, nz = -g.gy[i] * EX, l = Math.hypot(nx, 1, nz);
  return [nx / l, nz / l];
}
const elevAt = (px, py, big) => bil(big ? demS : dem, W, H, px, py);

// — layer 0: underpainting. Big loose strokes over everything, slightly darker and richer; plus a ragged fringe on bare canvas.
{
  const pts = progressive(0.49 / KM, (px, py) => {
    const i = idx(px, py);
    if (inside[i]) return 1;
    return out.d[i] < 13 ? 1.5 + out.d[i] * 0.12 : Infinity;
  });
  for (let k = 0; k < pts.length; k += 2) {
    const px = pts[k], py = pts[k + 1], i = idx(px, py), isIn = inside[i];
    const p = colourAt(px, py, -0.05, 0.8);
    let col = jitter(mix(p.col, [p.col[0] * 0.9, p.col[1] * 0.92, p.col[2] * 0.92], 0.6), 0.8);
    let alpha = 0, yaw = directionAt(px, py, true), len = 1.5 + R() * 1.0, wid = len * (0.27 + R() * 0.1);
    if (!isIn) {                                     // the painting peters out
      const t = clamp(out.d[i] / 16);
      col = mix(col, CANVAS, 0.3 + t * 0.4); alpha = t > 0.45 ? 3 : 2; len *= 0.62; wid = len * 0.24;
      const ni = out.near[i], ex = (ni % W) - px, ey = ((ni / W) | 0) - py;
      yaw = Math.atan2(ex, -ey) + (R() - 0.5) * 0.9;  // along the shore
    }
    if (p.c === C.FIELD) { wid = len * (0.34 + R() * 0.1); }
    add(0, { px, py, e: elevAt(px, py, true), n: normalAt(px, py, true), yaw, len, wid, col, shape: !isIn ? (R() < 0.6 ? SHAPE.DRY : SHAPE.LONG) : R() < 0.45 ? SHAPE.LONG : R() < 0.65 ? SHAPE.FLAT : SHAPE.COMMA, alpha, rank: (k / 2 + 1) / (pts.length / 2) });
  }
  log('layer 0', layers[0].length);
}

// — layer 1: the body of the painting. Medium strokes that follow the land; firs as upright dabs.
{
  const pts = progressive(0.162 / KM, (px, py) => (inside[idx(px, py)] ? 1 : Infinity));
  for (let k = 0; k < pts.length; k += 2) {
    const px = pts[k], py = pts[k + 1];
    const p = colourAt(px, py, 0, 1);
    let col = jitter(p.col), shape, upright = 0, len, wid, yaw = directionAt(px, py, false);
    if (p.c === C.FOREST || p.c === C.TREES) {
      if (R() < 0.72) {                              // an upright fir dab
        upright = 1; shape = SHAPE.FIR; len = (p.c === C.TREES ? 0.15 : 0.19) + R() * 0.1; wid = len * (0.5 + R() * 0.2);
      } else { shape = SHAPE.DAB; len = 0.42 + R() * 0.2; wid = len * 0.42; }
    } else if (p.c === C.FIELD) {
      shape = R() < 0.75 ? SHAPE.FLAT : SHAPE.LONG; len = 0.36 + R() * 0.3; wid = len * (0.42 + R() * 0.2);
    } else if (p.c === C.ROCK || p.c === C.SNOW) {
      shape = R() < 0.5 ? SHAPE.COMMA : SHAPE.DRY; len = 0.5 + R() * 0.35; wid = len * (0.26 + R() * 0.1);
    } else if (p.c === C.LAKE) {
      shape = SHAPE.FLAT; len = 0.4 + R() * 0.2; wid = len * 0.35; yaw = (R() - 0.5) * 0.3;
    } else {
      shape = [SHAPE.LONG, SHAPE.LONG, SHAPE.COMMA, SHAPE.DRY, SHAPE.DAB][(R() * 5) | 0]; len = 0.5 + R() * 0.38; wid = len * (0.26 + R() * 0.12);
    }
    add(1, { px, py, e: elevAt(px, py, false), n: normalAt(px, py, false), yaw, len, wid, col, shape, upright, alpha: 0, rank: (k / 2 + 1) / (pts.length / 2) });
  }
  log('layer 1', layers[1].length);
}

// — layer 2: small accents where there is something to say.
{
  const pts = progressive(0.09 / KM, (px, py) => {
    const i = idx(px, py);
    if (!inside[i]) return Infinity;
    return 1 / Math.sqrt(0.1 + 0.9 * clamp(detail[i] * 1.3));
  }, 7, 7);
  for (let k = 0; k < pts.length; k += 2) {
    const px = pts[k], py = pts[k + 1], i = idx(px, py);
    const hi = R() < 0.5;                             // half the accents are lights, half are darks
    const p = colourAt(px, py, hi ? 0.1 : -0.07, 1.2);
    let col = p.col, shape, upright = 0, len, wid, yaw = directionAt(px, py, false);
    if (p.c === C.FOREST || p.c === C.TREES) {
      upright = 1; shape = SHAPE.FIR; len = 0.09 + R() * 0.07; wid = len * (0.5 + R() * 0.2);
      // lighter dabs on the sunny side of the clumps, deep blue-green in between
      if (hi && p.band < 2) col = mix(col, hex(p.band === 0 ? '#63ad5e' : '#4a9458'), 0.6);
      else col = mix(col, hex('#1c4552'), 0.35);
    } else if (p.c === C.FIELD) {
      shape = R() < 0.6 ? SHAPE.FLAT : SHAPE.LONG; len = 0.2 + R() * 0.16; wid = len * (0.3 + R() * 0.25);
      if (hi) col = mix(col, CREAM, 0.18);
    } else if (p.c === C.ROCK || p.c === C.SNOW) {
      shape = R() < 0.6 ? SHAPE.COMMA : SHAPE.DRY; len = 0.2 + R() * 0.2; wid = len * (0.24 + R() * 0.1);
      if (p.c === C.ROCK && !hi) col = mix(col, hex('#6c6aa8'), 0.4);
      if (p.c === C.ROCK && hi && curv[i] > 4) col = mix(col, [255, 255, 255], 0.5);          // snow caught on the ledges
    } else if (p.c === C.LAKE) {
      shape = SHAPE.LONG; len = 0.25; wid = 0.05; yaw = (R() - 0.5) * 0.2; col = hi ? hex('#bfe3f7') : col;
    } else {
      shape = [SHAPE.COMMA, SHAPE.LONG, SHAPE.DAB, SHAPE.DRY][(R() * 4) | 0]; len = 0.19 + R() * 0.17; wid = len * (0.26 + R() * 0.14);
      // creamy light on sunny crests
      if (hi && p.band === 0 && curv[i] > 2) col = mix(col, CREAM, 0.3 + 0.25 * R());
      else if (hi && p.band === 0) col = mix(col, hex('#d6e37a'), 0.35);
    }
    add(2, { px, py, e: elevAt(px, py, false), n: normalAt(px, py, false), yaw, len, wid, col: jitter(col, 1.1), shape, upright, alpha: 0, rank: (k / 2 + 1) / (pts.length / 2) });
  }
  log('layer 2', layers[2].length);
}

// — layer 3: features. The Segre and its streams, lakeshine, roofs, flowers.
{
  // streams: walk every channel cell, a stroke every few cells
  let nRiver = 0;
  for (let i = 0; i < N; i++) {
    if (acc[i] < STREAM || !inside[i] || dem[i] > 2150) continue;
    const x = i % W, y = (i / W) | 0;
    if ((x + y * 3) % 2) continue;
    let d = i; for (let s = 0; s < 4 && flowTo[d] >= 0; s++) d = flowTo[d];
    let u = i; // upstream neighbour with the largest accumulation, for a smoother tangent
    const dx = (d % W) - x, dy = ((d / W) | 0) - y;
    if (!dx && !dy) continue;
    const big = Math.log2(acc[i] / STREAM);
    const wid = clamp(0.034 + big * 0.016, 0.034, 0.1) * (0.8 + R() * 0.4);
    const px = x + 0.5 + (R() - 0.5) * 0.5, py = y + 0.5 + (R() - 0.5) * 0.5;
    const shadeK = bil(light, W, H, px, py) < 0.29 ? 0.7 : 0;
    let col = WATER[(R() * 3) | 0]; if (R() < 0.16) col = WATER[3];
    add(3, { px, py, e: elevAt(px, py, false) + 4, n: normalAt(px, py, false), yaw: Math.atan2(dy, dx) + (R() - 0.5) * 0.2, len: 0.3 + R() * 0.12, wid, col: jitter(shade(col, shadeK), 0.5), shape: SHAPE.LONG, alpha: 0, rank: 0.0005 });
    nRiver++; void u;
  }
  // villages
  const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/places.geojson'), 'utf8')).features;
  let nRoof = 0;
  for (const f of places) {
    const [lng, lat] = f.geometry.coordinates, pr = f.properties.priority, kind = f.properties.kind;
    const cx = lngToPx(lng), cy = latToPx(lat);
    if (!inside[idx(cx, cy)]) continue;
    const rad = kind === 'town' ? 0.72 : pr === 3 ? 0.46 : pr === 2 ? 0.32 : kind === 'isolated_dwelling' ? 0.08 : kind === 'village' ? 0.24 : 0.17;   // km
    const n = Math.max(3, Math.round(22 * (rad / 0.32) ** 1.8));
    const street = R() * Math.PI;
    for (let k = 0; k < n; k++) {
      const a = R() * 6.2832, rr = rad * Math.sqrt(R()) * (0.35 + 0.65 * R());
      const px = cx + (Math.cos(a) * rr) / KM, py = cy + (Math.sin(a) * rr * 0.8) / KM;
      if (!inside[idx(px, py)]) continue;
      const lit = bil(light, W, H, px, py) > 0.29, rank = 0.02 + 0.98 * (k / n);
      // a house: a cream wall standing up, a red-brown roof sitting on it
      const wallH = 0.03 + R() * 0.022, wallW = 0.045 + R() * 0.03, e = elevAt(px, py, false) + 4;
      let wall = WALL[(R() * 3) | 0], roof = ROOF[(R() * 4) | 0];
      if (!lit) { wall = shade(wall, 0.75); roof = shade(roof, 0.6); }
      add(3, { px, py, e, n: [0, 0], yaw: 0, len: wallH, wid: wallW, col: jitter(wall, 0.5), shape: SHAPE.FLAT, upright: 1, alpha: 0, rank });
      add(3, { px, py, e: e + (wallH * 0.72 * 1000) / EX, n: [0, 0], yaw: 0, len: wallH * (0.85 + R() * 0.3), wid: wallW * 1.3, col: jitter(roof, 0.7), shape: SHAPE.DAB, upright: 1, alpha: 0, rank });
      nRoof++;
    }
    if (pr >= 2 || kind === 'village') {             // the bell tower
      const th = 0.1 + (pr >= 3 ? 0.035 : 0), te = elevAt(cx, cy, false) + 4;
      add(3, { px: cx, py: cy, e: te, n: [0, 0], yaw: 0, len: th, wid: 0.036, col: WALL[0], shape: SHAPE.FLAT, upright: 1, alpha: 0, rank: 0.004 });
      add(3, { px: cx, py: cy, e: te + (th * 0.86 * 1000) / EX, n: [0, 0], yaw: 0, len: 0.04, wid: 0.044, col: hex('#8f4634'), shape: SHAPE.FIR, upright: 1, alpha: 0, rank: 0.004 });
    }
  }
  // flowers: little clusters of one colour in the sunny grass
  let nFlower = 0;
  for (let k = 0; k < 2600; k++) {
    const cx = 150 + R() * 1000, cy = 120 + R() * 780, i = idx(cx, cy);
    if (!inside[i] || (cls[i] !== C.MEADOW && cls[i] !== C.ALP && cls[i] !== C.FIELD) || light[i] < 0.45) continue;
    const col = FLOWER[(R() * FLOWER.length) | 0], m = 3 + ((R() * 5) | 0);
    for (let q = 0; q < m; q++) {
      const px = cx + (R() - 0.5) * 5, py = cy + (R() - 0.5) * 5;
      if (!inside[idx(px, py)]) continue;
      const len = 0.034 + R() * 0.026;
      add(3, { px, py, e: elevAt(px, py, false) + 3, n: normalAt(px, py, true), yaw: R() * 6.28, len, wid: len * 0.8, col: jitter(col, 0.5), shape: SHAPE.DOT, alpha: 0, rank: 0.25 + 0.75 * R() });
      nFlower++;
    }
  }
  log('layer 3', layers[3].length, { nRiver, nRoof, nFlower });
}

// ───────────────────────────── 11. pack ─────────────────────────────
// 16 bytes: u16 x, u16 y(elev), u16 z | i8 nx, i8 nz | u8 yaw, u8 len, u8 wid, u8 rank | u8 r, g, b | u8 flags
// flags: bits 0-2 shape, 3 upright, 4-5 layer, 6-7 transparency level
const total = layers.reduce((a, l) => a + l.length, 0);
const buf = Buffer.alloc(24 + total * 16);
buf.write('TRC1', 0, 'ascii');
layers.forEach((l, k) => buf.writeUInt32LE(l.length, 4 + k * 4));
buf.writeUInt32LE(16, 20);
let o = 24;
layers.forEach((l, layer) => {
  for (const s of l) {
    buf.writeUInt16LE(clamp(Math.round((s.px / W) * 65535), 0, 65535), o);
    buf.writeUInt16LE(clamp(Math.round((s.e / 3200) * 65535), 0, 65535), o + 2);
    buf.writeUInt16LE(clamp(Math.round((s.py / H) * 65535), 0, 65535), o + 4);
    buf.writeInt8(clamp(Math.round(s.n[0] * 127), -127, 127), o + 6);
    buf.writeInt8(clamp(Math.round(s.n[1] * 127), -127, 127), o + 7);
    const yaw = ((s.yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    buf[o + 8] = Math.round((yaw / (2 * Math.PI)) * 256) & 255;
    buf[o + 9] = clamp(Math.round(s.len / LEN_UNIT[layer]), 1, 255);
    buf[o + 10] = clamp(Math.round(s.wid / WID_UNIT[layer]), 1, 255);
    buf[o + 11] = clamp(Math.round(-Math.log2(Math.max(1e-6, s.rank)) * 24), 0, 255);
    buf[o + 12] = Math.round(s.col[0]); buf[o + 13] = Math.round(s.col[1]); buf[o + 14] = Math.round(s.col[2]);
    buf[o + 15] = (s.shape & 7) | (s.upright ? 8 : 0) | (layer << 4) | ((s.alpha & 3) << 6);
    o += 16;
  }
});
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'strokes.bin'), buf);
log('strokes.bin', total, 'strokes,', (buf.length / 1e6).toFixed(2), 'MB');

// height map for the depth pre-pass, labels and navigation
{
  const hw = W / 2, hh = H / 2, px = new Uint8Array(hw * hh * 4);
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) {
    const i = y * 2 * W + x * 2;
    const e = (dem[i] + dem[i + 1] + dem[i + W] + dem[i + W + 1]) / 4, v = Math.round(e * 20);
    const m = inside[i] + inside[i + 1] + inside[i + W] + inside[i + W + 1];
    const k = (y * hw + x) * 4;
    px[k] = v >> 8; px[k + 1] = v & 255; px[k + 2] = m >= 2 ? 255 : 0; px[k + 3] = 255;
  }
  await png(path.join(OUT, 'height.png'), hw, hh, px);
}

// ───────────────────────────── debug: a top-down preview of the painting ─────────────────────────────
if (DBG) {
  const S = 1.5, cv = createCanvas(W * S, H * S), cx = cv.getContext('2d');
  cx.fillStyle = '#e9dfc6'; cx.fillRect(0, 0, W * S, H * S);
  layers.forEach((l) => {
    for (const s of l) {
      cx.save(); cx.translate(s.px * S, s.py * S);
      cx.globalAlpha = [1, 0.75, 0.5, 0.35][s.alpha];
      cx.fillStyle = `rgb(${s.col.map((v) => Math.round(v)).join(',')})`;
      if (s.upright) cx.fillRect((-s.wid / KM / 2) * S, (-s.len / KM) * S * 0.6, (s.wid / KM) * S, (s.len / KM) * S * 0.6);
      else { cx.rotate(s.yaw); cx.fillRect((-s.len / KM / 2) * S, (-s.wid / KM / 2) * S, (s.len / KM) * S, (s.wid / KM) * S); }
      cx.restore();
    }
  });
  fs.writeFileSync(path.join(DBG, 'preview.png'), cv.toBuffer('image/png'));
  const cc = { 0: [233, 223, 198], 1: [150, 200, 95], 2: [232, 200, 95], 3: [40, 100, 75], 4: [185, 178, 207], 5: [255, 255, 255], 6: [200, 215, 120], 7: [20, 60, 40], 8: [60, 140, 230] };
  const im = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) { const c = acc[i] > STREAM && inside[i] ? [40, 90, 255] : cc[cls[i]]; im[i * 4] = c[0]; im[i * 4 + 1] = c[1]; im[i * 4 + 2] = c[2]; im[i * 4 + 3] = 255; }
  await png(path.join(DBG, 'classes.png'), W, H, im);
}
log('done');

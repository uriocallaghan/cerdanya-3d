// Bake for «Planeta»: resamples the territory into an azimuthal-equidistant raster centred on Puigcerdà
// (the projection the little planet is wrapped with) and derives everything the page paints from:
//   height.webp  lossless, R,G = 16-bit height, B = 255 inside → 0 across the skirt         (terrain mesh, normals, collisions)
//   coverA.webp  R forest, G field (plain patchwork), B dryness          (information for the painter)
//   coverB.webp  R river ribbon, G village ground, B lake
//   inst.bin     instanced living things (houses, churches, firs, round trees, haystacks, sheep, cows)
//   world.json   projection constants, places (plane km + altitude), instance sections
// Run: node scripts/propostes/planeta/bake.mjs [debug.png]
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadSources, project, km2px, px2km, N, S, OUT, PUB, CENTER } from './src.mjs';

const PX = (2 * S) / N;            // km per pixel
const HQ0 = 300, HQ1 = 3000;       // height quantisation range (m)
const SEA = 560;                   // the skirt sinks to this height, well under the cloud sea
const SKIRT = 4.8;                 // km over which the land falls into cloud outside the territory
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
let seed = 20261112;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function blur(src, sigma, weight) { // separable gaussian, optionally normalised by a weight mask
  const r = Math.ceil(sigma * 2.5), k = []; let ks = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); ks += v; }
  const pass = (a, dx, dy) => { const o = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let s = 0;
      for (let i = -r; i <= r; i++) { const xx = clamp(x + i * dx, 0, N - 1), yy = clamp(y + i * dy, 0, N - 1); s += a[yy * N + xx] * k[i + r]; }
      o[y * N + x] = s / ks; }
    return o; };
  if (!weight) return pass(pass(src, 1, 0), 0, 1);
  const a = new Float32Array(N * N); for (let i = 0; i < N * N; i++) a[i] = src[i] * weight[i];
  const num = pass(pass(a, 1, 0), 0, 1), den = pass(pass(Float32Array.from(weight), 1, 0), 0, 1);
  for (let i = 0; i < N * N; i++) num[i] = den[i] > 1e-4 ? num[i] / den[i] : 0;
  return num;
}

console.time('sources');
const { h, valid, inside, rgb, pa } = await loadSources();
console.timeEnd('sources');

// ── skirt: outside the territory the land keeps the height of the nearest edge and sinks into the cloud sea
console.time('skirt');
const nx = new Int32Array(N * N).fill(-1), ny = new Int32Array(N * N).fill(-1);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (valid[y * N + x]) { nx[y * N + x] = x; ny[y * N + x] = y; }
const d2 = (o, x, y) => (nx[o] < 0 ? 1e12 : (nx[o] - x) ** 2 + (ny[o] - y) ** 2);
const relax = (x, y, ox, oy) => { const xx = x + ox, yy = y + oy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) return; const o = y * N + x, p = yy * N + xx; if (nx[p] < 0) return;
  const cand = (nx[p] - x) ** 2 + (ny[p] - y) ** 2; if (cand < d2(o, x, y)) { nx[o] = nx[p]; ny[o] = ny[p]; } };
for (let pass = 0; pass < 2; pass++) {
  for (let y = 0; y < N; y++) { for (let x = 0; x < N; x++) { relax(x, y, -1, 0); relax(x, y, 0, -1); relax(x, y, -1, -1); relax(x, y, 1, -1); } for (let x = N - 1; x >= 0; x--) relax(x, y, 1, 0); }
  for (let y = N - 1; y >= 0; y--) { for (let x = N - 1; x >= 0; x--) { relax(x, y, 1, 0); relax(x, y, 0, 1); relax(x, y, 1, 1); relax(x, y, -1, 1); } for (let x = 0; x < N; x++) relax(x, y, -1, 0); }
}
const hs = blur(h, 5, valid);                       // smoothed edge heights so the skirt has no streaks
const dist = new Float32Array(N * N);               // km to the territory (0 inside)
let H = new Float32Array(N * N);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = y * N + x;
  if (valid[o]) { H[o] = h[o]; continue; }
  const d = Math.sqrt(d2(o, x, y)) * PX; dist[o] = d;
  const he = hs[ny[o] * N + nx[o]], t = clamp(d / SKIRT);
  const roll = 60 * Math.sin(x * 0.045 + Math.sin(y * 0.03) * 2) * Math.sin(y * 0.05 + 1.3) * sstep(0, 0.3, t) * (1 - t);
  H[o] = SEA + (Math.min(he, 2500) - SEA) * Math.pow(1 - sstep(0, 1, t), 1.35) + roll; }
{ // soften the skirt (outside only), keeping the territory exact
  const b = blur(H, 3), b2 = blur(H, 9); for (let o = 0; o < N * N; o++) if (!valid[o]) { const v = b[o] + (b2[o] - b[o]) * sstep(0.3, 2.5, dist[o]); H[o] = H[o] + (v - H[o]) * sstep(0, 0.5, dist[o]); } }
console.timeEnd('skirt');

// ── slope / aspect
const slope = new Float32Array(N * N), north = new Float32Array(N * N);
for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const o = y * N + x;
  const gx = (H[o + 1] - H[o - 1]) / (2 * PX * 1000), gy = (H[o - N] - H[o + N]) / (2 * PX * 1000); // d/d east, d/d north
  slope[o] = Math.hypot(gx, gy); north[o] = slope[o] > 1e-4 ? gy / slope[o] : 0; }   // north>0: ground rises to the north = faces south
const slopeS = blur(slope, 2.5);

// ── land cover (photo used as information only)
console.time('cover');
const lum = new Float32Array(N * N), ge = new Float32Array(N * N), warm = new Float32Array(N * N), has = new Float32Array(N * N);
for (let o = 0; o < N * N; o++) { const r = rgb[o * 3], g = rgb[o * 3 + 1], b = rgb[o * 3 + 2];
  lum[o] = 0.3 * r + 0.59 * g + 0.11 * b; ge[o] = g - 0.5 * (r + b); warm[o] = (r - g) / (r + g + b + 1e-3); has[o] = pa[o] > 0.6 && valid[o] ? 1 : 0; }
const lumM = blur(lum, 22, has), warmM = blur(warm, 26, has);
let forest = new Float32Array(N * N), field = new Float32Array(N * N), dry = new Float32Array(N * N);
for (let o = 0; o < N * N; o++) { const e = H[o];
  const band = sstep(1000, 1250, e) * (1 - sstep(2150, 2380, e));
  const prior = band * sstep(0.08, 0.26, slopeS[o]) * (0.3 + 0.7 * sstep(0.25, -0.55, north[o]));
  let f = 0.4 * prior;
  if (has[o]) { const dark = sstep(0.98, 0.7, lum[o] / (lumM[o] + 1e-3)); const green = sstep(-0.015, 0.02, ge[o]);
    f = dark * (0.55 + 0.45 * green) * (1 - sstep(2200, 2420, e)) * (0.35 + 0.65 * sstep(0.03, 0.12, slopeS[o])) * 1.0 + 0.36 * prior;
    dry[o] = clamp(0.5 + (warm[o] - warmM[o]) * 9 + (lum[o] / (lumM[o] + 1e-3) - 1) * 0.8); }
  else { f = 0.5 * prior * (1 - sstep(0.1, 0.45, dist[o] / SKIRT)); dry[o] = 0.5; }
  forest[o] = clamp(f);
  field[o] = sstep(0.2, 0.085, slopeS[o]) * sstep(1560, 1400, e) * sstep(880, 960, e) * (valid[o] ? 1 : 0); }
forest = blur(forest, 1.6); dry = blur(dry, 1.2);
for (let o = 0; o < N * N; o++) field[o] *= 1 - sstep(0.45, 0.8, forest[o]) * 0.8;
field = blur(field, 2.2);
console.timeEnd('cover');

// ── rivers: priority-flood flow directions + accumulation on the real DEM
console.time('rivers');
const to = new Int32Array(N * N).fill(-1), order = [], seen = new Uint8Array(N * N);
{ const heap = []; // binary heap of [height, index]
  const push = (v, i) => { heap.push([v, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { let l = 2 * p + 1, r = l + 1, m = p; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === p) break; [heap[p], heap[m]] = [heap[m], heap[p]]; p = m; } } return top; };
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const o = y * N + x; if (!valid[o]) continue;
    if (!valid[o - 1] || !valid[o + 1] || !valid[o - N] || !valid[o + N]) { seen[o] = 1; push(h[o], o); } }
  const nb = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
  while (heap.length) { const [v, o] = pop(); order.push(o);
    for (const d of nb) { const p = o + d; if (!valid[p] || seen[p]) continue; seen[p] = 1; to[p] = o; push(Math.max(h[p], v + 1e-3), p); } } }
const acc = new Float32Array(N * N).fill(1);
for (let i = order.length - 1; i >= 0; i--) { const o = order[i]; if (to[o] >= 0) acc[to[o]] += acc[o]; }
const KM2 = PX * PX, T = 9 / KM2;               // a river needs ≥ 9 km² of catchment
const rc = createCanvas(N, N), rg = rc.getContext('2d'); rg.fillStyle = '#000'; rg.fillRect(0, 0, N, N);
rg.strokeStyle = '#fff'; rg.lineCap = 'round'; rg.lineJoin = 'round';
const upRiver = new Uint8Array(N * N); for (let o = 0; o < N * N; o++) if (acc[o] >= T && to[o] >= 0 && acc[to[o]] >= T) upRiver[to[o]] = 1;
const riverCells = [];
for (let o = 0; o < N * N; o++) { if (acc[o] < T) continue; riverCells.push(o); if (upRiver[o]) continue; // a head: follow it down to the edge
  const pts = []; let c = o; while (c >= 0) { pts.push([c % N, (c / N) | 0, acc[c]]); c = to[c]; }
  const sm = pts.map((p, i) => { let sx = 0, sy = 0, n = 0; for (let k = -6; k <= 6; k++) { const q = pts[clamp(i + k, 0, pts.length - 1)]; sx += q[0]; sy += q[1]; n++; } return [sx / n, sy / n, p[2]]; });
  for (let i = 1; i < sm.length; i++) { rg.lineWidth = clamp(1.2 + 0.75 * Math.log2(sm[i][2] * KM2 / 9), 1.2, 5.2);
    rg.beginPath(); rg.moveTo(sm[i - 1][0] + 0.5, sm[i - 1][1] + 0.5); rg.lineTo(sm[i][0] + 0.5, sm[i][1] + 0.5); rg.stroke(); } }
const rd = rg.getImageData(0, 0, N, N).data; let river = new Float32Array(N * N);
for (let o = 0; o < N * N; o++) river[o] = rd[o * 4] / 255;
river = blur(river, 1.1);
console.timeEnd('rivers');

// ── lakes: dead-flat water surfaces in the DEM
const lakeRaw = new Float32Array(N * N);
for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) { const o = y * N + x; if (!valid[o]) continue; let mn = 1e9, mx = -1e9;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const v = h[o + j * N + i]; if (v < mn) mn = v; if (v > mx) mx = v; }
  if (mx - mn < 0.6) lakeRaw[o] = 1; }
const lake = blur(blur(lakeRaw, 2).map((v) => (v > 0.25 ? 1 : 0)), 1.2);
for (let o = 0; o < N * N; o++) { forest[o] *= 1 - sstep(0.2, 0.6, lake[o]); field[o] *= 1 - sstep(0.1, 0.5, lake[o]); }

// ── places
const geo = JSON.parse(readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8'));
const sample = (a, x, y) => { const [fx, fy] = km2px(x, y), x0 = clamp(Math.floor(fx), 0, N - 2), y0 = clamp(Math.floor(fy), 0, N - 2), u = clamp(fx - x0), v = clamp(fy - y0), o = y0 * N + x0;
  return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + N] * (1 - u) + a[o + N + 1] * u) * v; };
const places = geo.features.map((f) => { const [x, y] = project(...f.geometry.coordinates), p = f.properties;
  return { n: p.name, x: +x.toFixed(3), y: +y.toFixed(3), a: Math.round(p.altitude ?? sample(H, x, y)), e: p.altitude == null ? 1 : 0, p: p.priority, k: p.kind }; })
  .sort((a, b) => b.p - a.p);
let town = new Float32Array(N * N);
for (const p of places) { const [cx, cy] = km2px(p.x, p.y), r = (0.2 + 0.15 * p.p) / PX;
  for (let y = Math.max(0, Math.floor(cy - 3 * r)); y <= Math.min(N - 1, cy + 3 * r); y++) for (let x = Math.max(0, Math.floor(cx - 3 * r)); x <= Math.min(N - 1, cx + 3 * r); x++) {
    const o = y * N + x, v = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r)); if (v > town[o]) town[o] = v; } }
for (let o = 0; o < N * N; o++) forest[o] *= 1 - 0.9 * sstep(0.25, 0.7, town[o]);

// ── living things
console.time('instances');
const sections = {}, chunks = [];
const emit = (name, list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  const buf = new Uint16Array(list.length * 4);
  list.forEach(([x, y, size, hue], i) => { buf[i * 4] = clamp(Math.round(((x + S) / (2 * S)) * 65535), 0, 65535); buf[i * 4 + 1] = clamp(Math.round(((S - y) / (2 * S)) * 65535), 0, 65535);
    buf[i * 4 + 2] = Math.round(clamp((sample(H, x, y) - HQ0) / (HQ1 - HQ0)) * 65535); buf[i * 4 + 3] = (Math.round(clamp(size / 2) * 255) << 8) | Math.round(clamp(hue) * 255); });
  sections[name] = { offset: chunks.reduce((s, c) => s + c.length, 0) / 4, count: list.length }; chunks.push(buf); };
const firs = [], rounds = [], hay = [], sheep = [], cows = [];
const STEP = 0.165;
for (let y = -S + 1; y < S - 1; y += STEP) for (let x = -S + 1; x < S - 1; x += STEP) {
  const px = x + (rnd() - 0.5) * STEP * 0.95, py = y + (rnd() - 0.5) * STEP * 0.95;
  const f = sample(forest, px, py), e = sample(H, px, py), t = sample(town, px, py), rv = sample(river, px, py), fl = sample(field, px, py), lk = sample(lake, px, py);
  if (e < 800 || t > 0.5 || rv > 0.35 || lk > 0.2) continue;
  const r = rnd();
  if (r < sstep(0.3, 0.72, f)) { (rnd() < sstep(1500, 1080, e) * 0.75 ? rounds : firs).push([px, py, 0.75 + rnd() * 0.6, rnd()]); continue; }
  if (rv > 0.04 && rv < 0.3 && e < 1500 && r < 0.3) { rounds.push([px, py, 0.7 + rnd() * 0.5, rnd()]); continue; }   // poplars along the water
  if (fl > 0.55 && sample(dry, px, py) > 0.4 && rnd() < 0.035) for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) hay.push([px + (rnd() - 0.5) * 0.3, py + (rnd() - 0.5) * 0.3, 0.8 + rnd() * 0.5, rnd()]);
  if (fl > 0.5 && r < 0.012) { rounds.push([px, py, 0.8 + rnd() * 0.5, rnd()]); continue; }                             // lone trees between fields
  if (e > 1300 && e < 2250 && f > 0.12 && r < 0.035) { firs.push([px, py, 0.7 + rnd() * 0.5, rnd()]); continue; }      // stragglers on the pastures
}
const meadowOK = (x, y) => { const e = sample(H, x, y); return Math.hypot(x, y) < 27 && sample(forest, x, y) < 0.25 && sample(slopeS, x, y) < 0.3 && sample(town, x, y) < 0.35 && sample(river, x, y) < 0.1 && sample(lake, x, y) < 0.1 && e > 950 && e < 2350 && dist[Math.round(km2px(x, y)[1]) * N + Math.round(km2px(x, y)[0])] === 0; };
for (let tries = 0, flocks = 0; flocks < 70 && tries < 20000; tries++) { const x = (rnd() * 2 - 1) * 28, y = (rnd() * 2 - 1) * 22; if (!meadowOK(x, y)) continue; flocks++;
  const cow = sample(H, x, y) < 1500 && rnd() < 0.45, n = cow ? 3 + Math.floor(rnd() * 3) : 5 + Math.floor(rnd() * 6);
  for (let k = 0; k < n; k++) { const a = rnd() * 6.283, r = 0.08 + Math.sqrt(rnd()) * 0.36, sx = x + Math.cos(a) * r, sy = y + Math.sin(a) * r; if (meadowOK(sx, sy)) (cow ? cows : sheep).push([sx, sy, 0.85 + rnd() * 0.35, rnd()]); } }
// villages: a cluster of cream houses with red roofs at every real place, a church where it matters
const houses = [], churches = [];
for (const p of places) {
  const n = [0, 2, 4, 8, 14][p.p], spread = 0.15 + 0.08 * Math.sqrt(n), placed = [];
  if (p.p >= 3) { placed.push([p.x, p.y]); churches.push([p.x, p.y, p.p === 4 ? 1.25 : 1.05, rnd()]); }
  for (let k = 0, tries = 0; k < n && tries < 300; tries++) {
    const a = rnd() * 6.2832, r = Math.sqrt(rnd()) * spread * 2.2, x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
    if (placed.some((q) => Math.hypot(q[0] - x, q[1] - y) < 0.24) || sample(river, x, y) > 0.12 || sample(lake, x, y) > 0.1 || sample(slopeS, x, y) > 0.45) continue;
    placed.push([x, y]); houses.push([x, y, (p.p === 1 ? 0.7 : 0.82) + rnd() * 0.4, rnd()]); k++;
  }
}
emit('house', houses); emit('church', churches);
emit('fir', firs); emit('round', rounds); emit('hay', hay); emit('sheep', sheep); emit('cow', cows);
const all = new Uint16Array(chunks.reduce((s, c) => s + c.length, 0)); { let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; } }
writeFileSync(path.join(OUT, 'inst.bin'), Buffer.from(all.buffer));
console.timeEnd('instances');
console.log(Object.fromEntries(Object.entries(sections).map(([k, v]) => [k, v.count])));

// ── write rasters
const hb = Buffer.alloc(N * N * 3), ca = Buffer.alloc(N * N * 3), cb = Buffer.alloc(N * N * 3);
for (let o = 0; o < N * N; o++) { const q = Math.round(clamp((H[o] - HQ0) / (HQ1 - HQ0)) * 65535);
  hb[o * 3] = q >> 8; hb[o * 3 + 1] = q & 255; hb[o * 3 + 2] = Math.round(255 * (1 - clamp(dist[o] / SKIRT)));   // 255 inside → 0 at the outer rim of the skirt
  ca[o * 3] = Math.round(clamp(forest[o]) * 255); ca[o * 3 + 1] = Math.round(clamp(field[o]) * 255); ca[o * 3 + 2] = Math.round(clamp(dry[o]) * 255);
  cb[o * 3] = Math.round(clamp(river[o]) * 255); cb[o * 3 + 1] = Math.round(clamp(town[o]) * 255); cb[o * 3 + 2] = Math.round(clamp(lake[o]) * 255); }
const raw = { raw: { width: N, height: N, channels: 3 } };
await sharp(hb, raw).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, 'height.webp'));
await sharp(ca, raw).webp({ quality: 86, effort: 6 }).toFile(path.join(OUT, 'coverA.webp'));
await sharp(cb, raw).webp({ quality: 88, effort: 6 }).toFile(path.join(OUT, 'coverB.webp'));
writeFileSync(path.join(OUT, 'world.json'), JSON.stringify({ n: N, s: S, hq: [HQ0, HQ1], center: CENTER, sections, places }));

// ── optional debug composite
if (process.argv[2]) { const dbg = Buffer.alloc(N * N * 3);
  for (let o = 0; o < N * N; o++) { let c = [150, 200, 100]; const e = H[o];
    if (field[o] > 0.5) c = dry[o] > 0.55 ? [225, 200, 110] : [170, 215, 110];
    if (forest[o] > 0.5) c = [40, 100, 75]; if (e > 2300) c = [185, 180, 200]; if (e > 2700) c = [250, 250, 250];
    if (town[o] > 0.5) c = [200, 90, 70]; if (lake[o] > 0.5) c = [60, 120, 220]; if (river[o] > 0.3) c = [70, 140, 230]; if (!valid[o]) c = c.map((v) => v * 0.5 + (e < 820 ? 120 : 60));
    dbg[o * 3] = c[0]; dbg[o * 3 + 1] = c[1]; dbg[o * 3 + 2] = c[2]; }
  await sharp(dbg, raw).resize(1024, 1024).png().toFile(process.argv[2]); }

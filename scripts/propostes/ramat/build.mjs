// «Transhumància» — offline preprocessing.
// Derives, from the z11 DEM and the orthophoto (used only as information), the
// land-cover map, the river/lake/drove-road distance fields, the high pastures,
// the bridges, and the village footprints that the page paints and simulates on.
// Run from the repo root:  node scripts/propostes/ramat/build.mjs
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { sharp, loadDem, loadImagery, loadJSON, W, H, lngToX, latToY } from './load.mjs';

console.time('t');
const OUT = 'public/propostes/ramat/data';
const DEBUG = process.argv[2]; // optional dir for debug PNGs
fs.mkdirSync(OUT, { recursive: true });
const N = W * H;
const idx = (x, y) => y * W + x;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

class Heap { // typed min-heap of (key, id)
  constructor(cap) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, id) {
    if (this.n === this.k.length) { const k = new Float64Array(this.n * 2), v = new Int32Array(this.n * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v; }
    let i = this.n++; const K = this.k, V = this.v;
    while (i) { const p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = key; V[i] = id;
  }
  pop() { // returns id; key in this.top
    const K = this.k, V = this.v, id = V[0]; this.top = K[0]; const key = K[--this.n], val = V[this.n];
    let i = 0; for (;;) { const l = 2 * i + 1; if (l >= this.n) break; const r = l + 1, m = r < this.n && K[r] < K[l] ? r : l; if (K[m] >= key) break; K[i] = K[m]; V[i] = V[m]; i = m; }
    K[i] = key; V[i] = val; return id;
  }
}

console.timeLog('t', '1. DEM, inside mask ');
// ---------- 1. DEM, inside mask (holes filled), outside filled by push-pull
const { h, inside } = await loadDem();
{ // anything outside not connected to the border is a hole → inside
  const seen = new Uint8Array(N), st = [];
  for (let x = 0; x < W; x++) st.push(idx(x, 0), idx(x, H - 1));
  for (let y = 0; y < H; y++) st.push(idx(0, y), idx(W - 1, y));
  while (st.length) {
    const i = st.pop(); if (seen[i] || inside[i]) continue; seen[i] = 1;
    const x = i % W, y = (i / W) | 0;
    if (x > 0) st.push(i - 1); if (x < W - 1) st.push(i + 1); if (y > 0) st.push(i - W); if (y < H - 1) st.push(i + W);
  }
  for (let i = 0; i < N; i++) if (!inside[i] && !seen[i]) inside[i] = 1;
}
function pushPull(val, mask) { // fill val where !mask by multiresolution averaging
  let levels = [{ v: Float32Array.from(val), m: Float32Array.from(mask), w: W, h: H }];
  while (levels.at(-1).w > 4) {
    const p = levels.at(-1), w = p.w >> 1, hh = p.h >> 1, v = new Float32Array(w * hh), m = new Float32Array(w * hh);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      let sv = 0, sm = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const j = (2 * y + dy) * p.w + 2 * x + dx; sv += p.v[j] * p.m[j]; sm += p.m[j]; }
      v[y * w + x] = sm ? sv / sm : 0; m[y * w + x] = Math.min(1, sm);
    }
    levels.push({ v, m, w, h: hh });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], c = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const j = y * p.w + x; if (p.m[j] >= 1) continue;
      const fx = Math.min(c.w - 1.001, Math.max(0, x / 2 - 0.25)), fy = Math.min(c.h - 1.001, Math.max(0, y / 2 - 0.25)), x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, k = y0 * c.w + x0;
      const cv = (c.v[k] * (1 - ax) + c.v[Math.min(k + 1, c.v.length - 1)] * ax) * (1 - ay) + (c.v[Math.min(k + c.w, c.v.length - 1)] * (1 - ax) + c.v[Math.min(k + c.w + 1, c.v.length - 1)] * ax) * ay;
      p.v[j] = p.v[j] * p.m[j] + cv * (1 - p.m[j]); p.m[j] = 1;
    }
  }
  return levels[0].v;
}
const hf = pushPull(h, Float32Array.from(inside));
// soft distance-to-outside (units) for later
const distOut = new Float32Array(N).fill(1e9);
{ // two-pass chamfer
  for (let i = 0; i < N; i++) if (!inside[i]) distOut[i] = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = idx(x, y); let d = distOut[i];
    if (x > 0) d = Math.min(d, distOut[i - 1] + 1); if (y > 0) d = Math.min(d, distOut[i - W] + 1);
    if (x > 0 && y > 0) d = Math.min(d, distOut[i - W - 1] + 1.414); if (x < W - 1 && y > 0) d = Math.min(d, distOut[i - W + 1] + 1.414); distOut[i] = d; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = idx(x, y); let d = distOut[i];
    if (x < W - 1) d = Math.min(d, distOut[i + 1] + 1); if (y < H - 1) d = Math.min(d, distOut[i + W] + 1);
    if (x < W - 1 && y < H - 1) d = Math.min(d, distOut[i + W + 1] + 1.414); if (x > 0 && y < H - 1) d = Math.min(d, distOut[i + W - 1] + 1.414); distOut[i] = d; }
}
const slope = new Float32Array(N); // rise per metre (DEM px ≈ 56 m)
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = idx(x, y), gx = (hf[i + 1] - hf[i - 1]) / 112, gy = (hf[i + W] - hf[i - W]) / 112;
  slope[i] = Math.hypot(gx, gy);
}

console.timeLog('t', '2. side raster (alta');
// ---------- 2. side raster (alta = IGN imagery, baixa = ICGC)
const muni = loadJSON('public/data/municipalities.geojson');
const sideCv = createCanvas(W, H), sctx = sideCv.getContext('2d');
sctx.fillStyle = '#000'; sctx.fillRect(0, 0, W, H); sctx.fillStyle = '#fff';
for (const f of muni.features) {
  if (f.properties.sector !== 'alta') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) { sctx.beginPath(); for (const ring of poly) ring.forEach(([lng, lat], k) => (k ? sctx.lineTo : sctx.moveTo).call(sctx, lngToX(lng), latToY(lat))); sctx.fill('evenodd'); }
}
const sideData = sctx.getImageData(0, 0, W, H).data;
const alta = new Uint8Array(N); for (let i = 0; i < N; i++) alta[i] = sideData[i * 4] > 127 ? 1 : 0;

console.timeLog('t', '3. land cover from t');
// ---------- 3. land cover from the orthophoto (information only)
const im = await loadImagery(11);
const lum = new Float32Array(N), grn = new Float32Array(N), sat = new Float32Array(N), blu = new Float32Array(N);
for (let i = 0; i < N; i++) {
  const r = im.data[i * 4], g = im.data[i * 4 + 1], b = im.data[i * 4 + 2];
  lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; grn[i] = g - (r + b) / 2; blu[i] = b - r;
  sat[i] = Math.max(r, g, b) - Math.min(r, g, b);
}
function norm(arr) { // standardise per side over inside pixels
  for (const s of [0, 1]) {
    let n = 0, m = 0, q = 0;
    for (let i = 0; i < N; i++) if (inside[i] && alta[i] === s) { n++; m += arr[i]; q += arr[i] * arr[i]; }
    m /= n; const sd = Math.sqrt(q / n - m * m) || 1;
    for (let i = 0; i < N; i++) if (alta[i] === s) arr[i] = (arr[i] - m) / sd;
  }
}
norm(lum); norm(grn); norm(sat); norm(blu);
const blur = (a, r) => { // separable box blur, 2 passes
  let src = a, tmp = new Float32Array(N), out = new Float32Array(N);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < H; y++) { let s = 0, c = 0; for (let x = -r; x < W + r; x++) {
      if (x + r < W) { s += src[idx(x + r, y)]; c++; } if (x - r - 1 >= 0) { s -= src[idx(x - r - 1, y)]; c--; }
      if (x >= 0 && x < W) tmp[idx(x, y)] = s / c; } }
    for (let x = 0; x < W; x++) { let s = 0, c = 0; for (let y = -r; y < H + r; y++) {
      if (y + r < H) { s += tmp[idx(x, y + r)]; c++; } if (y - r - 1 >= 0) { s -= tmp[idx(x, y - r - 1)]; c--; }
      if (y >= 0 && y < H) out[idx(x, y)] = s / c; } }
    src = out; out = new Float32Array(N);
  }
  return src;
};
const lumB = blur(lum, 1);
// lakes: very dark, flat, high
const lake = new Uint8Array(N);
for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
  const i = idx(x, y); if (!inside[i]) continue;
  let flat = 0; for (let d = -2; d <= 2; d++) flat = Math.max(flat, Math.abs(hf[i + d] - hf[i]), Math.abs(hf[i + d * W] - hf[i]));
  if (lumB[i] < -1.6 && flat < 6 && hf[i] > 1150) lake[i] = 1;
}
{ // keep blobs ≥ 6 px
  const seen = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (lake[i] && !seen[i]) {
    const comp = [], st = [i]; seen[i] = 1;
    while (st.length) { const j = st.pop(); comp.push(j); for (const k of [j - 1, j + 1, j - W, j + W]) if (lake[k] && !seen[k]) { seen[k] = 1; st.push(k); } }
    if (comp.length < 6) for (const j of comp) lake[j] = 0;
  }
}
const forest = new Float32Array(N), rock = new Float32Array(N), field = new Float32Array(N);
for (let i = 0; i < N; i++) {
  if (!inside[i] && distOut[i] > 0) { /* outside: fill below */ }
  const e = hf[i], s = slope[i];
  const dark = sstep(-0.1, -0.9, lum[i]);
  const treeline = 1 - sstep(2150, 2400, e);
  forest[i] = clamp(dark * treeline * (0.7 + 0.5 * sstep(-1, 0.5, grn[i] + 0.3)), 0, 1);
  const alp = sstep(2050, 2400, e);
  rock[i] = clamp(alp * (sstep(0.2, 1.2, lum[i]) * 0.8 + sstep(0.45, 0.9, s) * 0.9) + sstep(0.7, 1.1, s) * 0.6, 0, 1);
  field[i] = (1 - sstep(1250, 1450, e)) * (1 - sstep(0.07, 0.16, s)) * (1 - forest[i]);
}
for (let i = 0; i < N; i++) if (lake[i]) { forest[i] = 0; rock[i] = 0; field[i] = 0; }
const forestB = blur(forest, 1), rockB = blur(rock, 1), fieldB = blur(field, 2);
// urban footprints from places (drawn as sprite houses later; ground gets a little yard)
const places = loadJSON('public/data/places.geojson').features.map((f) => ({
  name: f.properties.name, pr: f.properties.priority, kind: f.properties.kind, alt: f.properties.altitude,
  desc: f.properties.description, x: lngToX(f.geometry.coordinates[0]), y: latToY(f.geometry.coordinates[1]),
}));
const urban = new Float32Array(N);
const villR = (p) => ({ 4: 7, 3: 5, 2: 3.2, 1: 1.8 }[p.pr] || 1.8) * (p.kind === 'neighbourhood' ? 0.8 : 1);
for (const p of places) {
  const r = villR(p), R = Math.ceil(r + 2);
  for (let y = Math.floor(p.y - R); y <= p.y + R; y++) for (let x = Math.floor(p.x - R); x <= p.x + R; x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const d = Math.hypot(x - p.x, y - p.y), v = 1 - sstep(r * 0.6, r + 1, d);
    urban[idx(x, y)] = Math.max(urban[idx(x, y)], v);
  }
}

console.timeLog('t', '4. rivers from flow ');
// ---------- 4. rivers from flow accumulation (D8 on the filled, pit-free DEM)
const z = Float64Array.from(hf);
{ // priority-flood pit filling with a tiny epsilon gradient
  const done = new Uint8Array(N); const hp = new Heap(1 << 16);
  const push = (zz, i) => hp.push(zz, i);
  // seeds: outside cells that touch the territory (water leaves through the outline)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = idx(x, y); if (inside[i]) continue; done[i] = 1;
    if (inside[i - 1] || inside[i + 1] || inside[i - W] || inside[i + W]) push(z[i], i);
  }
  for (let i = 0; i < N; i++) if (!inside[i]) done[i] = 1;
  while (hp.n) {
    const i = hp.pop(), zz = hp.top; const x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const j = idx(nx, ny);
      if (done[j]) continue; done[j] = 1; if (z[j] <= zz) z[j] = zz + 1e-3; push(z[j], j);
    }
  }
}
const down = new Int32Array(N).fill(-1);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  const i = idx(x, y); let best = 0, bj = -1;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const j = idx(x + dx, y + dy), g = (z[i] - z[j]) / Math.hypot(dx, dy); if (g > best) { best = g; bj = j; } }
  down[i] = bj;
}
const order = Int32Array.from({ length: N }, (_, i) => i).sort((a, b) => z[b] - z[a]);
const acc = new Float32Array(N).fill(1);
for (const i of order) if (down[i] >= 0) acc[down[i]] += acc[i];
// river half-width (units) from accumulation; only inside-ish cells
const riverW = new Float32Array(N);
let maxAcc = 0; for (let i = 0; i < N; i++) if (inside[i]) maxAcc = Math.max(maxAcc, acc[i]);
for (let i = 0; i < N; i++) {
  if (distOut[i] < 1 && !inside[i]) continue;
  const a = acc[i]; if (a < 900) continue;
  riverW[i] = 0.26 + 0.9 * Math.pow((Math.log(a) - Math.log(900)) / (Math.log(maxAcc) - Math.log(900)), 1.6);
}
console.log('max accumulation', maxAcc);
// big rivers (obstacles for the flock): half-width > 0.45
console.timeLog('t', '5. high pastures (pl');
// ---------- 5. high pastures (pletes) and bridges
const riverNear = new Uint8Array(N); // rivers dilated by 3 units (for siting the folds)
for (let i = 0; i < N; i++) if (riverW[i] > 0.2) { const x0 = i % W, y0 = (i / W) | 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = x0 + dx, y = y0 + dy; if (x >= 0 && y >= 0 && x < W && y < H) riverNear[idx(x, y)] = Math.max(riverNear[idx(x, y)], riverW[i] > 0.45 ? 2 : 1); } }
const pick = (name, lng, lat, r, emin, emax) => {
  const cx = lngToX(lng), cy = latToY(lat); let best = -1e9, bx = cx, by = cy;
  for (let y = Math.round(cy - r); y <= cy + r; y++) for (let x = Math.round(cx - r); x <= cx + r; x++) {
    const i = idx(x, y); if (!inside[i] || distOut[i] < 6) continue;
    let sc = -slope[i] * 30 - forestB[i] * 6 - rockB[i] * 3 - lake[i] * 9 - Math.hypot(x - cx, y - cy) * 0.04 - (riverW[i] > 0 ? 3 : 0);
    if (hf[i] < emin || hf[i] > emax) sc -= 20;
    // neighbourhood flatness and openness
    let nb = 0; for (let d = -4; d <= 4; d += 2) nb += slope[idx(x + d, y)] + slope[idx(x, y + d)] + forestB[idx(x + d, y)] + forestB[idx(x, y + d)];
    sc -= nb * 2;
    // the fold (radius ~14) must not straddle a river, a lake, a village or a forest
    for (let k = 0; k < 16; k++) for (const rr of [5, 10, 15]) {
      const j = idx(Math.round(x + Math.cos(k * 0.3927) * rr), Math.round(y + Math.sin(k * 0.3927) * rr));
      sc -= (riverNear[j] === 2 ? 14 : riverNear[j] * 4) + lake[j] * 6 + forestB[j] * 0.8 + urban[j] * 3 + (inside[j] ? 0 : 8) + slope[j] * 3;
    }
    if (sc > best) { best = sc; bx = x; by = y; }
  }
  return { name, x: bx, y: by, alt: Math.round(hf[idx(bx, by)]) };
};
const pastures = [
  { ...pick('Prats de Malniu', 1.778, 42.462, 14, 1950, 2250), season: 'estiu', desc: 'Pastures altes de Meranges, entre estanys i pins negres.' },
  { ...pick('Prat d’Aguiló', 1.712, 42.303, 16, 1850, 2150), season: 'estiu', desc: 'Prat penjat al peu de les parets del Cadí, terra de pastors.' },
  { ...pick('Pla de les Bulloses', 2.000, 42.560, 16, 1950, 2150), season: 'estiu', desc: 'Prats humits al peu del Carlit, vora el gran estany.' },
  { ...pick('Coma de Dorres', 1.945, 42.515, 14, 1700, 2100), season: 'estiu', desc: 'Cortals i prats de dall damunt de Dorres, de cara al sol.' },
];
const lowlands = [
  { ...pick('Pleta de Saga', 1.862, 42.418, 5, 1100, 1250), season: 'tardor', desc: 'Prats de la plana on el ramat passa la tardor, vora el Segre.' },
  { ...pick('Prats de Sanavastre', 1.851, 42.384, 12, 1050, 1250), season: 'tardor', desc: 'Prats de dall al fons de la plana, entre freixes i rec.' },
  { ...pick('Prats de Llívia', 1.968, 42.452, 6, 1150, 1300), season: 'tardor', desc: 'Prats humits de la plana de Llívia, tancats amb parets seques.' },
];
console.log(pastures, lowlands);
// bridges over the big rivers near real crossings
const bigRiver = (i) => riverW[i] > 0.45;
const bridges = [];
for (const [name, lng, lat] of [['Puigcerdà', 1.925, 42.424], ['Bolvir', 1.879, 42.412], ['Isòvol', 1.818, 42.382],
  ['Bellver', 1.775, 42.368], ['Prullans', 1.736, 42.373], ['Martinet', 1.695, 42.362], ['Sanavastre', 1.853, 42.395],
  ['Llívia', 1.97, 42.455], ['Queixans', 1.917, 42.405], ['All', 1.838, 42.392]]) {
  const cx = lngToX(lng), cy = latToY(lat); let best = 1e9, b = null;
  for (let y = Math.round(cy - 10); y <= cy + 10; y++) for (let x = Math.round(cx - 10); x <= cx + 10; x++) {
    const i = idx(x, y); if (!bigRiver(i)) continue; const d = Math.hypot(x - cx, y - cy); if (d < best) { best = d; b = [x, y]; }
  }
  if (!b) continue;
  // river direction at the crossing
  const i = idx(b[0], b[1]), j = down[i]; const dx = (j % W) - b[0], dy = ((j / W) | 0) - b[1];
  if (bridges.some((o) => Math.hypot(o.x - b[0], o.y - b[1]) < 8)) continue;
  bridges.push({ name, x: b[0] + 0.5, y: b[1] + 0.5, dir: Math.atan2(dy, dx), w: riverW[i] });
}
console.log('bridges', bridges.length);

console.timeLog('t', '6. drove roads (caba');
// ---------- 6. drove roads (cabaneres): least-cost paths plain → pastures
const cost = new Float32Array(N);
for (let i = 0; i < N; i++) {
  cost[i] = 1 + 40 * slope[i] * slope[i] + 7 * forestB[i] + 5 * rockB[i] + 60 * lake[i] + 3 * urban[i] + (inside[i] ? 0 : 50) + (riverW[i] > 0.2 ? 6 : 0) + (bigRiver(i) ? 400 : 0);
}
for (const b of bridges) for (let y = Math.floor(b.y - 3); y <= b.y + 3; y++) for (let x = Math.floor(b.x - 3); x <= b.x + 3; x++) cost[idx(x, y)] = Math.min(cost[idx(x, y)], 1.2);
function dijkstra(srcs) {
  const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const hp = new Heap(1 << 16); const push = (d, i) => hp.push(d, i);
  for (const s of srcs) { dist[s] = 0; push(0, s); }
  let pops = 0;
  while (hp.n) {
    const i = hp.pop(), d = hp.top; pops++; if (d > dist[i]) continue; const x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue;
      const j = idx(nx, ny), nd = d + (cost[i] + cost[j]) * 0.5 * (dx && dy ? 1.414 : 1);
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push(nd, j); }
    }
  }
  console.timeLog('t', 'dijkstra pops ' + pops);
  return prev;
}
const pathMask = new Uint8Array(N);
const starts = [...lowlands, ...['Ger', 'Bellver de Cerdanya', 'Puigcerdà', 'Llívia', 'Martinet', 'Alp', 'Das', 'Meranges', 'Lles de Cerdanya', 'Targasona', 'Enveig', 'Sallagosa', 'Bolvir', 'Prullans', 'Urús']
  .map((n) => places.find((p) => p.name === n)).filter(Boolean)];
const cx = (i) => (i % W) + 0.5, cy = (i) => ((i / W) | 0) + 0.5;
function chaikin(pts, it) { // pts: [x, y, w]
  for (let k = 0; k < it; k++) {
    if (pts.length < 3) return pts;
    const o = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1];
      o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]); }
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
function stampLine(arr, pts, R) { // arr = min(dist to polyline - w)
  for (let s = 0; s < pts.length - 1; s++) {
    const [ax, ay, aw] = pts[s], [bx, by, bw] = pts[s + 1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-6;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - R)); y <= Math.min(H - 1, Math.ceil(Math.max(ay, by) + R)); y++)
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - R)); x <= Math.min(W - 1, Math.ceil(Math.max(ax, bx) + R)); x++) {
        const px = x + 0.5, py = y + 0.5; const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
        const d = Math.hypot(px - ax - dx * t, py - ay - dy * t) - (aw + (bw - aw) * t);
        const j = idx(x, y); if (d < arr[j]) arr[j] = d;
      }
  }
}
const pathD = new Float32Array(N).fill(6);
let nPaths = 0;
for (const dst of [...pastures, ...lowlands.slice(0, 1)]) {
  const prev = dijkstra([idx(Math.round(dst.x), Math.round(dst.y))]);
  for (const s of starts) {
    if (s === dst) continue;
    let i = idx(Math.round(s.x), Math.round(s.y)), n = 0; const pts = [];
    while (i >= 0 && n++ < 5000) { pts.push([cx(i), cy(i), 0]); if (pathMask[i] && n > 1) break; pathMask[i] = 1; i = prev[i]; }
    if (pts.length > 1) { stampLine(pathD, chaikin(pts, 3), 6); nPaths++; }
  }
}
console.log('paths', nPaths);
function distField(mask, maxD) { // two-pass chamfer distance to the nearest set cell
  const d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = mask[i] ? 0 : 1e9;
  const D = 1.4142;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = idx(x, y); let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1); if (y > 0) { v = Math.min(v, d[i - W] + 1); if (x > 0) v = Math.min(v, d[i - W - 1] + D); if (x < W - 1) v = Math.min(v, d[i - W + 1] + D); } d[i] = v; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = idx(x, y); let v = d[i];
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1); if (y < H - 1) { v = Math.min(v, d[i + W] + 1); if (x < W - 1) v = Math.min(v, d[i + W + 1] + D); if (x > 0) v = Math.min(v, d[i + W - 1] + D); } d[i] = v; }
  for (let i = 0; i < N; i++) d[i] = Math.min(maxD, d[i]);
  return d;
}
function distFieldSlow(mask, maxD) { // brute force stamp
  const d = new Float32Array(N).fill(maxD);
  const R = Math.ceil(maxD);
  for (let i = 0; i < N; i++) if (mask[i]) {
    const x0 = i % W, y0 = (i / W) | 0;
    for (let y = Math.max(0, y0 - R); y <= Math.min(H - 1, y0 + R); y++) for (let x = Math.max(0, x0 - R); x <= Math.min(W - 1, x0 + R); x++) {
      const dd = Math.hypot(x - x0, y - y0); const j = idx(x, y); if (dd < d[j]) d[j] = dd;
    }
  }
  return d;
}
// rivers: chains from sources down to the first junction, smoothed, signed distance (d - halfwidth)
const rivD = new Float32Array(N).fill(6.4);
{
  const hasUp = new Uint8Array(N), seen = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (riverW[i] > 0 && down[i] >= 0) hasUp[down[i]] = 1;
  const order2 = []; for (let i = 0; i < N; i++) if (riverW[i] > 0 && !hasUp[i]) order2.push(i);
  // longest/biggest first doesn't matter: each chain stops where it meets a stamped one
  for (const s of order2) {
    let i = s; const pts = []; let n = 0;
    while (i >= 0 && n++ < 20000) { pts.push([cx(i), cy(i), riverW[i] || 0.26]); if (seen[i] && n > 1) break; seen[i] = 1; if (riverW[i] <= 0) break; i = down[i]; }
    if (pts.length > 1) stampLine(rivD, chaikin(pts, 2), 7);
  }
}
const rivDB = rivD;
// lake signed distance
const lakeIn = distField(lake, 8), lakeOut = distField(Uint8Array.from(lake, (v) => 1 - v), 8);
const lakeSD = new Float32Array(N); for (let i = 0; i < N; i++) lakeSD[i] = lake[i] ? -lakeOut[i] : lakeIn[i];
const lakeSDB = blur(lakeSD, 1);

console.timeLog('t', '7. write textures');
// ---------- 7. write textures
// land.webp: R forest, G rock, B field, A inside (soft, from distOut)
// lines.webp: R river SD (128 + d*20), G path dist (d*40), B lake SD (128 + d*20), A urban
// all images fully opaque (canvas decoding premultiplies alpha)
// land.webp: R forest, G rock, B field · lines.webp: R river SD (128 + d*20), G path dist (d*40), B lake SD (128 + d*20)
// mask.webp: R inside, G urban
const land = Buffer.alloc(N * 3), lines = Buffer.alloc(N * 3), mask = Buffer.alloc(N * 3);
for (let i = 0; i < N; i++) {
  land[i * 3] = clamp(forestB[i] * 255, 0, 255); land[i * 3 + 1] = clamp(rockB[i] * 255, 0, 255); land[i * 3 + 2] = clamp(fieldB[i] * 255, 0, 255);
  lines[i * 3] = clamp(128 + rivDB[i] * 20, 0, 255); lines[i * 3 + 1] = clamp(Math.max(0, pathD[i]) * 40, 0, 255); lines[i * 3 + 2] = clamp(128 + lakeSDB[i] * 20, 0, 255);
  mask[i * 3] = inside[i] ? 255 : 0; mask[i * 3 + 1] = clamp(urban[i] * 255, 0, 255);
}
for (const [name, buf] of [['land', land], ['lines', lines], ['mask', mask]])
  await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(`${OUT}/${name}.webp`);
const r1 = (v) => Math.round(v * 10) / 10;
fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify({
  pastures: pastures.map((p) => ({ ...p, x: r1(p.x + 0.5), y: r1(p.y + 0.5) })),
  lowlands: lowlands.map((p) => ({ ...p, x: r1(p.x + 0.5), y: r1(p.y + 0.5) })),
  bridges: bridges.map((b) => ({ ...b, dir: Math.round(b.dir * 100) / 100, w: r1(b.w) })),
  places: places.map((p) => ({ name: p.name, pr: p.pr, kind: p.kind, alt: p.alt ?? Math.round(hf[idx(Math.round(p.x), Math.round(p.y))]), desc: p.desc, x: r1(p.x), y: r1(p.y) })),
}));
if (DEBUG) {
  const dbg = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) {
    let r = 120 + field[i] * 80, g = 170, b = 90;
    r = r * (1 - forestB[i]) + 20 * forestB[i]; g = g * (1 - forestB[i]) + 80 * forestB[i]; b = b * (1 - forestB[i]) + 60 * forestB[i];
    r += rockB[i] * 90; g += rockB[i] * 40; b += rockB[i] * 90;
    if (rivDB[i] < 0) { r = 40; g = 90; b = 220; }
    if (lake[i]) { r = 20; g = 40; b = 160; }
    if (pathD[i] < 1.1) { r = 240; g = 220; b = 150; }
    if (urban[i] > 0.5) { r = 220; g = 60; b = 40; }
    if (!inside[i]) { r *= 0.4; g *= 0.4; b *= 0.4; }
    dbg[i * 3] = clamp(r, 0, 255); dbg[i * 3 + 1] = clamp(g, 0, 255); dbg[i * 3 + 2] = clamp(b, 0, 255);
  }
  for (const p of [...pastures, ...lowlands]) for (let d = -3; d <= 3; d++) for (const [x, y] of [[p.x + d, p.y], [p.x, p.y + d]]) { const i = idx(Math.round(x), Math.round(y)); dbg[i * 3] = 255; dbg[i * 3 + 1] = 0; dbg[i * 3 + 2] = 255; }
  for (const b of bridges) for (let d = -2; d <= 2; d++) { const i = idx(Math.round(b.x + d), Math.round(b.y)); dbg[i * 3] = 0; dbg[i * 3 + 1] = 0; dbg[i * 3 + 2] = 0; }
  await sharp(dbg, { raw: { width: W, height: H, channels: 3 } }).png().toFile(`${DEBUG}/classes.png`);
}
console.log('done');

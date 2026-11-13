// Diorama bake: turns the z11 DEM + z12 orthophoto + places into the four small
// files the proposal loads:
//   terra.png   height grid (16 bit in R,G) + inside mask (B)
//   ground.webp hand-"painted" ground colours (flat gouache masses, field quilt, rivers…)
//   things.bin  where every little object stands (trees, houses, animals, haystacks…)
//   meta.json   grid geometry and the table of contents of things.bin
// The orthophoto is only read as information (dark = forest, flat + open = fields).
// usage: node scripts/propostes/diorama/bake.mjs [debugDir]
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { ROOT, mosaic, elevations, MW, MH, lngToPx, latToPx, X0, Y0 } from './mosaic.mjs';

const OUT = path.join(ROOT, 'public/propostes/diorama/data');
const DEBUG = process.argv[2];
mkdirSync(OUT, { recursive: true });

const SUN = [-0.29, 0.545, 0.79]; // direction towards the sun (east, up, south); the page lights the scene with the same one
const KM = 0.0564;      // km per z11 pixel at 42.45° N
const STEP = 3;         // mosaic pixels per terrain grid cell
const TEX = 6;          // ground texture pixels per mosaic pixel (≈ 9 m per texel)
const PXK = TEX / 3.4;  // strokes and dabs were sized for the first, coarser texture
const idx = (x, y) => y * MW + x;

// ───────────────────────── seeded random + noise ─────────────────────────
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296); }
const hash2 = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const fade = (t) => t * t * (3 - 2 * t);
function vnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = fade(x - xi), fy = fade(y - yi);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const fbm = (x, y, s = 0) => (vnoise(x, y, s) * 4 + vnoise(x * 2.03, y * 2.03, s + 1) * 2 + vnoise(x * 4.1, y * 4.1, s + 2)) / 7;

// ───────────────────────── rasters ─────────────────────────
console.time('load');
const demRaw = elevations(await mosaic('dem'));
const insRaw = elevations(await mosaic('inset'));
const photo12 = await mosaic('imagery', 12);
console.timeEnd('load');

// inside mask, with the small holes of the municipal union filled
const inside = new Uint8Array(MW * MH);
{
  const out = new Uint8Array(MW * MH), stack = [];
  for (let x = 0; x < MW; x++) stack.push(idx(x, 0), idx(x, MH - 1));
  for (let y = 0; y < MH; y++) stack.push(idx(0, y), idx(MW - 1, y));
  while (stack.length) {
    const i = stack.pop();
    if (out[i] || insRaw[i] > 0) continue;
    out[i] = 1;
    const x = i % MW, y = (i / MW) | 0;
    if (x > 0) stack.push(i - 1); if (x < MW - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - MW); if (y < MH - 1) stack.push(i + MW);
  }
  for (let i = 0; i < MW * MH; i++) inside[i] = out[i] ? 0 : 1;
}
// elevations: fill the holes (0 m) by diffusion from their neighbours
const dem = Float32Array.from(demRaw);
for (let pass = 0; pass < 40; pass++) {
  let todo = 0;
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y);
    if (dem[i] > 0) continue;
    let s = 0, n = 0;
    for (const j of [i - 1, i + 1, i - MW, i + MW]) if (dem[j] > 0) { s += dem[j]; n++; }
    if (n) { dem[i] = -s / n; } else if (inside[i]) todo++;
  }
  for (let i = 0; i < dem.length; i++) if (dem[i] < 0) dem[i] = -dem[i];
  if (!todo && pass > 12) break;
}

function blur(src, r, weight) { // separable box blur ×3 ≈ gaussian; optional normalising weight
  const a = Float32Array.from(src), w = weight ? Float32Array.from(weight) : null, tmp = new Float32Array(a.length);
  const pass = (buf) => {
    for (let it = 0; it < 3; it++) {
      for (let y = 0; y < MH; y++) { let s = 0; const row = y * MW;
        for (let x = -r; x < MW; x++) { if (x + r < MW) s += buf[row + x + r]; if (x - r - 1 >= 0) s -= buf[row + x - r - 1]; if (x >= 0) tmp[row + x] = s / (2 * r + 1); } }
      for (let x = 0; x < MW; x++) { let s = 0;
        for (let y = -r; y < MH; y++) { if (y + r < MH) s += tmp[(y + r) * MW + x]; if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * MW + x]; if (y >= 0) buf[y * MW + x] = s / (2 * r + 1); } }
    }
  };
  if (w) { for (let i = 0; i < a.length; i++) a[i] *= w[i]; pass(a); pass(w); for (let i = 0; i < a.length; i++) a[i] = w[i] > 1e-4 ? a[i] / w[i] : 0; } else pass(a);
  return a;
}
const bil = (f, x, y) => {
  x = Math.min(MW - 1.001, Math.max(0, x)); y = Math.min(MH - 1.001, Math.max(0, y));
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * MW + xi;
  return f[i] * (1 - fx) * (1 - fy) + f[i + 1] * fx * (1 - fy) + f[i + MW] * (1 - fx) * fy + f[i + MW + 1] * fx * fy;
};

// a wider-than-inside weight so the smoothed relief does not sag at the cliff edge
const hasDem = Float32Array.from(dem, (v) => (v > 0 ? 1 : 0));
const demS = blur(dem, 2, hasDem);          // rounded relief for the model
const demL = blur(dem, 6, hasDem);          // very soft relief for colour bands
const slope = new Float32Array(MW * MH);    // degrees, on the rounded relief
for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
  const i = idx(x, y), dx = (demS[i + 1] - demS[i - 1]) / (2 * KM * 1000), dy = (demS[i + MW] - demS[i - MW]) / (2 * KM * 1000);
  slope[i] = (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI;
}
const slopeS = blur(slope, 2);

// photo → luminance + "warmth" at mosaic resolution
const lum = new Float32Array(MW * MH), warm = new Float32Array(MW * MH);
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
    const p = ((y * 2 + dy) * photo12.w + x * 2 + dx) * 4;
    if (photo12.data[p + 3] < 200) continue;
    r += photo12.data[p]; g += photo12.data[p + 1]; b += photo12.data[p + 2]; n++;
  }
  if (!n) continue;
  lum[idx(x, y)] = (0.3 * r + 0.59 * g + 0.11 * b) / n;
  warm[idx(x, y)] = (r - b) / n;
}
// the two national photo sources differ in exposure: compare each pixel with its surroundings
const lumWide = blur(lum, 40, inside);
const lumS = blur(lum, 1, inside);

// lakes: flat water in the raw relief
const lake = new Uint8Array(MW * MH);
{
  const flat = new Uint8Array(MW * MH);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y); if (!inside[i]) continue;
    let m = 0; for (const j of [i - 1, i + 1, i - MW, i + MW, i - MW - 1, i - MW + 1, i + MW - 1, i + MW + 1]) m = Math.max(m, Math.abs(demRaw[j] - demRaw[i]));
    flat[i] = m < 0.35 && demRaw[i] > 1400 && lum[i] < 70 ? 1 : 0;
  }
  const seen = new Uint8Array(MW * MH);
  for (let i = 0; i < flat.length; i++) {
    if (!flat[i] || seen[i]) continue;
    const comp = [i]; seen[i] = 1;
    for (let k = 0; k < comp.length; k++) { const c = comp[k]; for (const j of [c - 1, c + 1, c - MW, c + MW]) if (flat[j] && !seen[j]) { seen[j] = 1; comp.push(j); } }
    if (comp.length >= 14) for (const c of comp) lake[c] = 1;
  }
}
const lakeF = blur(Float32Array.from(lake), 1);

// forest: dark in the photo, below the tree line
const forestRaw = new Float32Array(MW * MH);
for (let i = 0; i < MW * MH; i++) {
  if (!inside[i]) continue;
  const e = demS[i];
  const flatFloor = slopeS[i] < 7 && e < 1400;
  const dark = lumS[i] < (flatFloor ? Math.min(60, lumWide[i] * 0.74) : Math.min(78, lumWide[i] * 0.97 + 2));
  const treeline = e < 2330 - 90 * 0 && e > 0;
  forestRaw[i] = dark && treeline && !lake[i] ? 1 : 0;
}
const forestF = blur(forestRaw, 2);

// fields: the open, flat valley floor
const fieldRaw = new Float32Array(MW * MH);
for (let i = 0; i < MW * MH; i++) {
  if (!inside[i]) continue;
  fieldRaw[i] = slopeS[i] < 6.5 && demS[i] < 1560 && forestF[i] < 0.45 ? 1 : 0;
}
const fieldF = blur(fieldRaw, 3);

// ───────────────────────── rivers (flow accumulation) ─────────────────────────
console.time('rivers');
const rivers = []; // polylines of [x, y, width] in mosaic pixels
const riverF = new Float32Array(MW * MH);
{
  const N = MW * MH, filled = new Float32Array(N), done = new Uint8Array(N);
  // priority flood from everything that is not inside
  const heap = []; // binary heap of [elev, index]
  const push = (e, i) => { heap.push([e, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = k * 2 + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const NB = [-1, 1, -MW, MW, -MW - 1, -MW + 1, MW - 1, MW + 1];
  const down = new Int32Array(N).fill(-1);
  for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
    const i = idx(x, y); if (!inside[i]) continue;
    for (const d of NB) if (!inside[i + d]) { filled[i] = dem[i]; done[i] = 1; push(dem[i], i); break; }
  }
  const order = [];
  while (heap.length) {
    const [e, i] = pop(); order.push(i);
    for (const d of NB) { const j = i + d; if (!inside[j] || done[j]) continue; done[j] = 1; filled[j] = Math.max(dem[j], e + 0.01); down[j] = i; push(filled[j], j); }
  }
  const acc = new Float32Array(N).fill(1);
  for (let k = order.length - 1; k >= 0; k--) { const i = order[k]; if (down[i] >= 0) acc[down[i]] += acc[i]; }
  const T = 2600, isR = (i) => acc[i] > T;
  const visited = new Uint8Array(N);
  const hasUp = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (isR(i) && down[i] >= 0) hasUp[down[i]] = 1;
  const heads = []; for (let i = 0; i < N; i++) if (isR(i) && !hasUp[i]) heads.push(i);
  heads.sort((a, b) => acc[a] - acc[b]);
  for (const h of heads) {
    const line = []; let i = h;
    while (i >= 0) { line.push([i % MW, (i / MW) | 0, Math.min(5.2, 0.55 + Math.pow(acc[i] / T, 0.42) * 0.62)]); if (visited[i]) break; visited[i] = 1; i = down[i]; }
    if (line.length < 6) continue;
    // smooth the D8 staircase
    for (let it = 0; it < 12; it++) for (let k = 1; k < line.length - 1; k++) { line[k][0] = (line[k - 1][0] + line[k][0] * 2 + line[k + 1][0]) / 4; line[k][1] = (line[k - 1][1] + line[k][1] * 2 + line[k + 1][1]) / 4; }
    rivers.push(line);
  }
  for (const line of rivers) for (const [x, y, w] of line) riverF[idx(Math.round(x), Math.round(y))] = w;
}
console.timeEnd('rivers');

// ───────────────────────── crop + world frame ─────────────────────────
let bx0 = MW, by0 = MH, bx1 = 0, by1 = 0;
for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (inside[idx(x, y)]) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
const cx0 = bx0 - 6, cy0 = by0 - 6;
const GW = Math.ceil((bx1 + 6 - cx0) / STEP) + 1, GH = Math.ceil((by1 + 6 - cy0) / STEP) + 1;
const cw = (GW - 1) * STEP, ch = (GH - 1) * STEP;         // crop size in mosaic px
const pcx = cx0 + cw / 2, pcy = cy0 + ch / 2;              // world origin in mosaic px
const toWorld = (px, py) => [(px - pcx) * KM, (py - pcy) * KM];
console.log({ GW, GH, cw, ch, cx0, cy0, km: [cw * KM, ch * KM] });

// terra.png
{
  const buf = Buffer.alloc(GW * GH * 4);
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const x = cx0 + gx * STEP, y = cy0 + gy * STEP, i = idx(x, y), o = (gy * GW + gx) * 4;
    const h = Math.round(Math.max(0, demS[i]) * 20);
    buf[o] = h >> 8; buf[o + 1] = h & 255; buf[o + 2] = inside[i] ? 255 : 0; buf[o + 3] = 255;
  }
  await sharp(buf, { raw: { width: GW, height: GH, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(OUT, 'terra.png'));
}

// ───────────────────────── places → houses ─────────────────────────
const places = JSON.parse(readFileSync(path.join(ROOT, 'public/data/places.geojson'), 'utf8')).features
  .map((f) => ({ ...f.properties, px: lngToPx(f.geometry.coordinates[0]), py: latToPx(f.geometry.coordinates[1]) }))
  .sort((a, b) => b.priority - a.priority);
const R = rng(20261112);
const T = { fir: [], pine: [], leaf: [], poplar: [], house: [], barn: [], church: [], chapel: [], sheep: [], cow: [], hay: [], rock: [] };
// world size of one model unit, in km (the page uses the same table): small, so the valley reads wide
const SIZE = { fir: 0.2, pine: 0.2, leaf: 0.15, poplar: 0.2, house: 0.085, barn: 0.085, church: 0.1, chapel: 0.1, sheep: 0.04, cow: 0.05, hay: 0.06, rock: 0.07 };
const add = (list, px, py, rot, scale, variant) => list.push([px, py, rot, scale, variant]);
const HOUSES = { 4: 70, 3: 30, 2: 14, 1: 7 }, RADIUS = { 4: 12, 3: 8, 2: 5.5, 1: 4 }; // radius in mosaic px
const houseAt = []; // [px, py, r] for separation and clearings
const clear = new Float32Array(MW * MH); // 1 where a village keeps the trees away
for (const p of places) {
  if (!inside[idx(Math.round(p.px), Math.round(p.py))]) continue;
  const n = HOUSES[p.priority], rad = RADIUS[p.priority], dir = R() * Math.PI;
  const own = [];
  if (p.priority >= 2) { add(p.priority >= 3 ? T.church : T.chapel, p.px, p.py, dir + (R() - 0.5) * 0.3, p.priority >= 4 ? 1.5 : p.priority >= 3 ? 1.2 : 1, p.priority); houseAt.push([p.px, p.py, 2.0]); own.push([p.px, p.py]); }
  let tries = 0;
  while (own.length < n + (p.priority >= 2 ? 1 : 0) && tries++ < 900) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * rad * (0.25 + (0.75 * tries) / 900 + 0.35), x = p.px + Math.cos(a) * d, y = p.py + Math.sin(a) * d * 0.8;
    const i = idx(Math.round(x), Math.round(y));
    if (!inside[i] || !inside[i + 3] || !inside[i - 3] || !inside[i + 3 * MW] || !inside[i - 3 * MW] || slopeS[i] > 24 || lakeF[i] > 0.05 || riverF[i] > 1.2) continue;
    if (houseAt.some(([hx, hy, hr]) => Math.hypot(hx - x, hy - y) < hr + 0.95)) continue;
    // houses huddle round the church along one street direction; barns (bordes) sit towards the edge
    const big = p.priority >= 3 && R() < 0.35, barn = Math.hypot(x - p.px, y - p.py) > rad * 0.55 && R() < 0.35;
    add(barn ? T.barn : T.house, x, y, dir + (R() < 0.3 ? Math.PI / 2 : 0) + (R() - 0.5) * 0.2, (big ? 1.2 : 0.85) + R() * 0.3, Math.floor(R() * 8));
    houseAt.push([x, y, big ? 1.15 : 0.95]); own.push([x, y]);
  }
  for (const [x, y] of own) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const j = idx(Math.round(x) + dx, Math.round(y) + dy), d = Math.hypot(dx, dy);
    if (j >= 0 && j < clear.length) clear[j] = Math.max(clear[j], 1 - d / 4.5);
  }
}
const clearF = blur(clear, 1);

// ───────────────────────── field quilt ─────────────────────────
const CELL = 8.2; // mosaic px ≈ 460 m
const seedOf = (cx, cy) => [(cx + 0.15 + 0.7 * hash2(cx, cy, 11)) * CELL, (cy + 0.15 + 0.7 * hash2(cx, cy, 12)) * CELL];
function quilt(x, y) { // → [cell id hash, border distance, seed x, seed y]
  const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  let d1 = 1e9, d2 = 1e9, bx = 0, by = 0, sx = 0, sy = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const [px, py] = seedOf(cx + i, cy + j), d = Math.abs(px - x) * 0.85 + Math.abs(py - y) * 0.6 + Math.hypot(px - x, py - y) * 0.45;
    if (d < d1) { d2 = d1; d1 = d; bx = cx + i; by = cy + j; sx = px; sy = py; } else if (d < d2) d2 = d;
  }
  return [bx, by, d2 - d1, sx, sy];
}
const GREENS = ['#b8d66a', '#a3cf5e', '#8fc65a', '#7dbd58', '#c4dc78', '#9ed06c', '#6fb457', '#aed581', '#89c462'];
const GOLDS = ['#f0d86a', '#e8c95a', '#f5e391', '#e2bc52', '#f2d77c', '#ead57a', '#dcae58'];
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const GREENS_ = GREENS.map(hex), GOLDS_ = GOLDS.map(hex);
const fieldInfo = (bx, by, sx, sy) => {
  const w = bil(warm, sx, sy), gold = hash2(bx, by, 21) < (w > 34 ? 0.5 : 0.24);
  const pal = gold ? GOLDS_ : GREENS_;
  return { gold, col: pal[Math.floor(hash2(bx, by, 22) * pal.length)], ang: hash2(bx, by, 23) * Math.PI, striped: hash2(bx, by, 24) < 0.42 };
};

// ───────────────────────── paint the ground ─────────────────────────
console.time('paint');
const TW = Math.round(cw * TEX), TH = Math.round(ch * TEX);
const img = new Uint8ClampedArray(TW * TH * 4);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const C = {
  low: hex('#b4d665'), mid: hex('#8ccb5c'), high: hex('#74bd5e'), alp: hex('#a9cc6c'), dry: hex('#cdd486'),
  forest: hex('#2e7350'), forest2: hex('#3d8757'), rock: hex('#bdb7d2'), rock2: hex('#a39cc4'), scree: hex('#d0cadd'), crag: hex('#8c84b6'),
  snow: hex('#ffffff'), snow2: hex('#e8eefc'), lake: hex('#58b3ea'), lake2: hex('#8fd3f5'), hedge: hex('#4f9a52'), village: hex('#d8ccae'),
};
for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
  const x = cx0 + tx / TEX, y = cy0 + ty / TEX, o = (ty * TW + tx) * 4;
  const nA = fbm(x / 26, y / 26, 3), nB = fbm(x / 7, y / 7, 5), nC = vnoise(x / 1.6, y / 1.6, 7);
  const e = bil(demL, x, y) + (nA - 0.5) * 260 + (nB - 0.5) * 90, s = bil(slopeS, x, y);
  let c;
  // meadows: a few confident bands, warm and yellow low down, cooler higher, straw-coloured near the top
  if (e < 1340) c = C.low; else if (e < 1720) c = C.mid; else if (e < 2020) c = C.high; else if (e < 2240) c = C.alp; else c = C.dry;
  if (nB > 0.62 && e < 2240) c = mix(c, C.low, 0.45);            // lighter dabs
  // rock and snow
  const eS = bil(demS, x, y) + (nA - 0.5) * 150 + (nB - 0.5) * 80;
  const rocky = eS + s * 11;
  if (rocky > 2560) {
    c = s > 27 ? C.rock2 : nB > 0.56 ? C.scree : C.rock;
    const ledge = eS / 62 + nA * 2.2; if (ledge - Math.floor(ledge) < 0.2) c = mix(c, C.crag, 0.75); // ledges following the contours
  }
  if (eS - s * 2.5 > 2610) c = nB > 0.4 ? C.snow : C.snow2;
  // forest floor
  const f = bil(forestF, x, y) + (nB - 0.5) * 0.3 - bil(clearF, x, y) * 0.9;
  if (f > 0.5 && rocky < 2540) c = nA > 0.55 ? C.forest2 : C.forest;
  // fields
  const q = bil(fieldF, x, y) + (nB - 0.5) * 0.12;
  if (q > 0.52 && f <= 0.5) {
    const [bx, by, bd, sx, sy] = quilt(x + (nB - 0.5) * 2.2, y + (nA - 0.5) * 2.2);
    const fi = fieldInfo(bx, by, sx, sy);
    c = fi.col;
    if (fi.striped) { const t = (x * Math.cos(fi.ang) + y * Math.sin(fi.ang)) * 2.1; if (t - Math.floor(t) < 0.42) c = mix(c, fi.gold ? [190, 150, 70] : [70, 150, 70], 0.2); }
    // hedges between the fields, antialiased over one texel so the edges do not stair-step
    const hw = 0.5 / TEX, hk = Math.min(1, Math.max(0, (0.55 - bd) / (2 * hw) + 0.5));
    if (hk > 0) c = mix(c, C.hedge, hk);
  }
  // village ground
  const v = bil(clearF, x, y) + (nB - 0.5) * 0.25;
  if (v > 0.62) c = mix(c, C.village, 0.8);
  // lakes
  const lk = bil(lakeF, x, y);
  if (lk > 0.45) c = lk > 0.62 ? C.lake : C.lake2;
  // brush grain: mostly flat, a little streaky
  const g = 0.955 + (nC - 0.5) * 0.07 + (vnoise(x / 9 + y / 31, y / 3.1, 9) - 0.5) * 0.08;
  img[o] = c[0] * g; img[o + 1] = c[1] * g; img[o + 2] = c[2] * g; img[o + 3] = inside[idx(Math.round(x), Math.round(y))] || 1 ? 255 : 0;
}
const canvas = createCanvas(TW, TH), ctx = canvas.getContext('2d');
{
  const id = ctx.createImageData(TW, TH); id.data.set(img); ctx.putImageData(id, 0, 0);
}
const tX = (px) => (px - cx0) * TEX, tY = (py) => (py - cy0) * TEX;
// rivers: a darker bank, the water, and a pale ribbon of light
ctx.lineCap = 'round'; ctx.lineJoin = 'round';
for (const [col, k, dw] of [['#4f9bd6', 1, 1.1], ['#74c4f0', 1, 0], ['#c9ecfb', 0.34, 0]]) {
  ctx.strokeStyle = col;
  // each piece is a curve from one mid-point to the next, bending through the vertex between them
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const line of rivers) for (let i = 1; i < line.length - 1; i++) {
    const a = i === 1 ? line[0] : mid(line[i - 1], line[i]), b = line[i], c = i === line.length - 2 ? line[i + 1] : mid(line[i], line[i + 1]);
    ctx.lineWidth = b[2] * TEX * 0.62 * k + dw * PXK;
    ctx.beginPath(); ctx.moveTo(tX(a[0]), tY(a[1])); ctx.quadraticCurveTo(tX(b[0]), tY(b[1]), tX(c[0]), tY(c[1])); ctx.stroke();
  }
}
// flowers: tiny dabs on the open meadows
{
  const FL = ['#ffffff', '#fff6b0', '#ffd24a', '#ff9db5', '#f6f0ff', '#ffffff'];
  for (let k = 0; k < 70000 * 1.6; k++) {
    const x = cx0 + R() * cw, y = cy0 + R() * ch, i = idx(Math.round(x), Math.round(y));
    if (!inside[i] || forestF[i] > 0.35 || demS[i] > 2350 || lakeF[i] > 0.1 || riverF[i] > 0 || clearF[i] > 0.5) continue;
    if (fbm(x / 14, y / 14, 31) < 0.5) continue; // flowers come in drifts
    ctx.fillStyle = FL[Math.floor(R() * FL.length)];
    const r = (0.9 + R() * 0.8) * PXK; ctx.beginPath(); ctx.arc(tX(x), tY(y), r, 0, 7); ctx.fill();
  }
}
// country lanes: a minimum spanning tree over the places, keeping only the short hops
{
  const elev = (p) => demS[idx(Math.round(p.px), Math.round(p.py))];
  const cost = (a, b) => Math.hypot(a.px - b.px, a.py - b.py) * (1 + Math.abs(elev(a) - elev(b)) / 260);
  const ps = places.filter((p) => inside[idx(Math.round(p.px), Math.round(p.py))]);
  const inTree = new Uint8Array(ps.length), best = new Float32Array(ps.length).fill(1e9), from = new Int32Array(ps.length).fill(-1), lanes = [];
  best[0] = 0;
  for (let n = 0; n < ps.length; n++) {
    let u = -1; for (let i = 0; i < ps.length; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
    inTree[u] = 1; if (from[u] >= 0 && best[u] < 95) lanes.push([ps[from[u]], ps[u]]);
    for (let i = 0; i < ps.length; i++) { if (inTree[i]) continue; const c = cost(ps[u], ps[i]); if (c < best[i]) { best[i] = c; from[i] = u; } }
  }
  const draw = (w, col) => { ctx.strokeStyle = col; ctx.lineWidth = w; for (const [a, b] of lanes) {
    const mx = (a.px + b.px) / 2, my = (a.py + b.py) / 2, dx = b.px - a.px, dy = b.py - a.py, k = (hash2(Math.round(a.px), Math.round(b.py), 51) - 0.5) * 0.5;
    ctx.beginPath(); ctx.moveTo(tX(a.px), tY(a.py)); ctx.quadraticCurveTo(tX(mx - dy * k), tY(my + dx * k), tX(b.px), tY(b.py)); ctx.stroke(); } };
  draw(4.6 * PXK * 0.8, '#d9c48c'); draw(3.0 * PXK * 0.8, '#f6ebc6');
}
// lanes inside a village: every house to its nearest neighbour
ctx.strokeStyle = '#f6ebc6'; ctx.lineWidth = 2.2 * PXK * 0.8;
for (const [hx, hy] of [...T.house, ...T.barn]) {
  let bd = 1e9, bx = hx, by = hy;
  for (const [ox, oy] of houseAt) { const d = Math.hypot(ox - hx, oy - hy); if (d > 0.01 && d < bd) { bd = d; bx = ox; by = oy; } }
  if (bd < 9) { ctx.beginPath(); ctx.moveTo(tX(hx), tY(hy)); ctx.lineTo(tX(bx), tY(by)); ctx.stroke(); }
}
console.timeEnd('paint');

// ───────────────────────── scatter the little things ─────────────────────────
const free = (x, y, r) => !houseAt.some(([hx, hy, hr]) => Math.hypot(hx - x, hy - y) < hr + r);
const insideAt = (x, y) => { const i = idx(Math.round(x), Math.round(y)); return inside[i] && inside[i - 2] && inside[i + 2] && inside[i - 2 * MW] && inside[i + 2 * MW]; };
// trees on a jittered grid wherever the photo says forest
{
  const SP = 2.2; // mosaic px between trees ≈ 125 m
  for (let gy = 0; gy * SP < ch; gy++) for (let gx = 0; gx * SP < cw; gx++) {
    const x = cx0 + (gx + 0.5 + (R() - 0.5) * 0.9 + (gy % 2) * 0.5) * SP, y = cy0 + (gy + 0.5 + (R() - 0.5) * 0.9) * SP;
    if (!insideAt(x, y)) continue;
    const i = idx(Math.round(x), Math.round(y)), e = demS[i];
    const f = bil(forestF, x, y) - bil(clearF, x, y) * 0.9;
    if (f < 0.42 + R() * 0.2 || lakeF[i] > 0.05 || riverF[i] > 1.6 || !free(x, y, 0.8)) continue;
    if (e > 2300 + (fbm(x / 20, y / 20, 41) - 0.5) * 240) continue;
    const leafy = e < 1180 + R() * 260;
    const edge = Math.min(1, Math.max(0, (f - 0.42) / 0.4)), high = Math.max(0, (e - 1900) / 450);
    // low down: oak and ash; the montane belt: Scots pine (pi roig); higher up: mountain pine and fir (pi negre, avet)
    const pine = !leafy && e < 1750 + (fbm(x / 16, y / 16, 43) - 0.5) * 300;
    if (leafy) add(T.leaf, x, y, R() * 6.28, 0.8 + R() * 0.5, Math.floor(R() * 3));
    else if (pine) add(T.pine, x, y, R() * 6.28, (0.75 + R() * 0.45) * (0.8 + 0.2 * edge), Math.floor(R() * 4));
    else add(T.fir, x, y, R() * 6.28, (0.72 + R() * 0.5) * (0.75 + 0.25 * edge) * (1 - 0.3 * high), Math.floor(R() * 4));
  }
}
// broadleaf trees: along the rivers of the plain, and here and there on the hedges
for (const line of rivers) for (let k = 2; k < line.length - 2; k += 1) {
  const [x0, y0, w] = line[k], e = demS[idx(Math.round(x0), Math.round(y0))];
  if (e > 1500 || R() < 0.62) continue;
  const tx = line[k + 1][0] - line[k - 1][0], ty = line[k + 1][1] - line[k - 1][1], l = Math.hypot(tx, ty) || 1, side = R() < 0.5 ? -1 : 1, off = (w * 0.5 + 1.3 + R() * 1.6) * side;
  const x = x0 + (-ty / l) * off, y = y0 + (tx / l) * off;
  if (!insideAt(x, y) || !free(x, y, 0.8) || bil(forestF, x, y) > 0.5) continue;
  // rows of poplars (pollancres) and ash along the rivers of the plain
  if (R() < 0.6) add(T.poplar, x, y, R() * 6.28, 0.8 + R() * 0.45, R() < 0.18 ? 3 : Math.floor(R() * 3));
  else add(T.leaf, x, y, R() * 6.28, 0.75 + R() * 0.55, Math.floor(R() * 4));
}
{ const cap = T.leaf.length + 420; for (let k = 0; k < 60000 && T.leaf.length < cap; k++) {
  const x = cx0 + R() * cw, y = cy0 + R() * ch;
  if (!insideAt(x, y)) continue;
  const i = idx(Math.round(x), Math.round(y));
  if (bil(fieldF, x, y) < 0.6 || forestF[i] > 0.4 || !free(x, y, 0.8) || riverF[i] > 0) continue;
  const [, , bd] = quilt(x, y); if (bd > 0.9) continue; // on a hedge line: ash (freixes), birch, the odd poplar
  if (R() < 0.15) add(T.poplar, x, y, R() * 6.28, 0.7 + R() * 0.4, Math.floor(R() * 3));
  else add(T.leaf, x, y, R() * 6.28, 0.6 + R() * 0.5, Math.floor(R() * 4));
} }
// a few garden trees (ash, walnut) at the edge of the villages
for (const [hx, hy] of houseAt) if (R() < 0.3) {
  const a = R() * 6.28, d = 1.8 + R() * 1.4, x = hx + Math.cos(a) * d, y = hy + Math.sin(a) * d;
  if (insideAt(x, y) && free(x, y, 0.7) && demS[idx(Math.round(x), Math.round(y))] < 1700) add(T.leaf, x, y, R() * 6.28, 0.55 + R() * 0.35, Math.floor(R() * 4));
}
// flocks of sheep on the mountain meadows, herds of cows lower down
const openMeadow = (x, y, lo, hi, maxSlope) => {
  if (!insideAt(x, y)) return false; const i = idx(Math.round(x), Math.round(y));
  return demS[i] > lo && demS[i] < hi && slopeS[i] < maxSlope && forestF[i] < 0.18 && lakeF[i] < 0.05 && riverF[i] === 0 && clearF[i] < 0.3 && free(x, y, 1.5);
};
for (let flocks = 0, k = 0; flocks < 70 && k < 40000; k++) {
  const x = cx0 + R() * cw, y = cy0 + R() * ch; if (!openMeadow(x, y, 1500, 2250, 17)) continue;
  flocks++; const n = 7 + Math.floor(R() * 9), dir = R() * 6.28;
  for (let j = 0; j < n; j++) { const a = R() * 6.28, d = Math.sqrt(R()) * 2.6, sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d * 0.7; if (openMeadow(sx, sy, 1400, 2350, 22)) add(T.sheep, sx, sy, dir + (R() - 0.5) * 1.6, 0.85 + R() * 0.35, R() < 0.08 ? 1 : 0); }
}
for (let herds = 0, k = 0; herds < 60 && k < 40000; k++) {
  const x = cx0 + R() * cw, y = cy0 + R() * ch; if (!openMeadow(x, y, 1000, 2000, 13)) continue;
  const fld = bil(fieldF, x, y) > 0.5; if (fld && R() < 0.5) continue;
  herds++; const n = 4 + Math.floor(R() * 6), dir = R() * 6.28;
  for (let j = 0; j < n; j++) { const a = R() * 6.28, d = Math.sqrt(R()) * 2.8 + 0.4, sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d; if (openMeadow(sx, sy, 950, 2100, 16)) add(T.cow, sx, sy, dir + (R() - 0.5) * 2, 0.9 + R() * 0.3, Math.floor(R() * 3)); }
}
// haystacks on the golden fields
for (let k = 0; k < 90000 && T.hay.length < 230; k++) {
  const x = cx0 + R() * cw, y = cy0 + R() * ch; if (!insideAt(x, y)) continue;
  const i = idx(Math.round(x), Math.round(y));
  if (bil(fieldF, x, y) < 0.75 || forestF[i] > 0.2 || riverF[i] > 0 || !free(x, y, 1.4)) continue;
  const [bx, by, bd, sx, sy] = quilt(x, y); if (bd < 1.6 || !fieldInfo(bx, by, sx, sy).gold) continue;
  const n = 1 + Math.floor(R() * 3);
  for (let j = 0; j < n; j++) add(T.hay, x + (R() - 0.5) * 2.4, y + (R() - 0.5) * 2.4, R() * 6.28, 0.8 + R() * 0.4, 0);
}
// boulders on the high ground
for (let k = 0; k < 60000 && T.rock.length < 520; k++) {
  const x = cx0 + R() * cw, y = cy0 + R() * ch; if (!insideAt(x, y)) continue;
  const i = idx(Math.round(x), Math.round(y));
  if (demS[i] + slopeS[i] * 9 < 2380 || lakeF[i] > 0.05) continue;
  add(T.rock, x, y, R() * 6.28, 0.6 + R() * 1.1, demS[i] > 2640 ? 1 : 0);
}

// ───────────────────────── painted shadows under the things ─────────────────────────
// Every tree, house and animal gets a blue-violet shadow on the ground, falling away from the sun.
// They are drawn opaque on a separate sheet first, so overlapping shadows do not get darker.
{
  const sheet = createCanvas(TW, TH), sc = sheet.getContext('2d');
  sc.fillStyle = '#ffffff'; sc.fillRect(0, 0, TW, TH);
  sc.fillStyle = "#8496e2";
  const hl = Math.hypot(SUN[0], SUN[2]), dx = -SUN[0] / hl, dy = -SUN[2] / hl, reach = hl / SUN[1]; // shadow length per unit of height
  const PX = TEX / KM; // texture px per km
  const OLD = { fir: 0.4, pine: 0.4, leaf: 0.3, poplar: 0.3, house: 0.175, barn: 0.175, church: 0.19, chapel: 0.19, sheep: 0.085, cow: 0.105, hay: 0.13, rock: 0.11 };
  const blob = (px, py, h, along, across) => { // an ellipse lying from the foot of the thing towards its shadow tip
    const cx = tX(px) + dx * h * reach * 0.5 * PX, cy = tY(py) + dy * h * reach * 0.5 * PX;
    sc.beginPath(); sc.ellipse(cx, cy, along * PX, across * PX, Math.atan2(dy, dx), 0, Math.PI * 2); sc.fill();
  };
  const k = (kind) => SIZE[kind] / OLD[kind]; // the shadow shapes were drawn for the first, larger models
  for (const kind of ['fir', 'pine']) for (const [px, py, , s0] of T[kind]) { // conifers throw long pointed shadows
    const sc1 = s0 * k(kind), h = 0.4 * sc1, w = 0.13 * sc1 * PX, L = h * reach * 0.8 * PX, x = tX(px), y = tY(py);
    sc.beginPath(); sc.moveTo(x - dy * w, y + dx * w); sc.lineTo(x + dy * w, y - dx * w); sc.lineTo(x + dx * L, y + dy * L); sc.closePath(); sc.fill();
    sc.beginPath(); sc.arc(x, y, w, 0, 7); sc.fill();
  }
  for (const [px, py, , s0] of T.leaf) { const s1 = s0 * k('leaf'); blob(px, py, 0.2 * s1, 0.17 * s1, 0.115 * s1); }
  for (const [px, py, , s0] of T.poplar) { const s1 = s0 * k('poplar'); blob(px, py, 0.4 * s1, 0.24 * s1, 0.06 * s1); }
  for (const kind of ['house', 'barn']) for (const [px, py, , s0] of T[kind]) { const s1 = s0 * k(kind); blob(px, py, 0.17 * s1, 0.19 * s1, 0.115 * s1); }
  for (const kind of ['church', 'chapel']) for (const [px, py, , s0] of T[kind]) { const s1 = s0 * k(kind); blob(px, py, 0.22 * s1, 0.24 * s1, 0.13 * s1); blob(px, py, 0.5 * s1, 0.3 * s1, 0.07 * s1); }
  for (const [px, py, , s0] of T.hay) { const s1 = s0 * k('hay'); blob(px, py, 0.1 * s1, 0.085 * s1, 0.06 * s1); }
  // (sheep and cows walk about, so they get no painted shadow)
  for (const [px, py, , s0] of T.rock) { const s1 = s0 * k('rock'); blob(px, py, 0.04 * s1, 0.06 * s1, 0.04 * s1); }
  ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(sheet, 0, 0); ctx.globalCompositeOperation = 'source-over';
}
const groundPng = canvas.toBuffer('image/png');
await sharp(groundPng).webp({ quality: 84, effort: 6 }).toFile(path.join(OUT, 'ground.webp'));
if (DEBUG) await sharp(groundPng).resize(1400).png().toFile(path.join(DEBUG, 'ground.png'));

// things.bin: 8 bytes each — x, z in metres (int16), rotation, scale, variant, spare
const names = Object.keys(T), total = names.reduce((n, k) => n + T[k].length, 0);
const bin = Buffer.alloc(total * 8);
let o = 0;
for (const k of names) for (const [px, py, rot, scale, variant] of T[k]) {
  const [wx, wz] = toWorld(px, py);
  bin.writeInt16LE(Math.round(wx * 1000), o); bin.writeInt16LE(Math.round(wz * 1000), o + 2);
  bin[o + 4] = Math.round((((rot % 6.2832) + 6.2832) % 6.2832) / 6.2832 * 255); bin[o + 5] = Math.min(255, Math.round(scale * 100)); bin[o + 6] = variant; o += 8;
}
writeFileSync(path.join(OUT, 'things.bin'), bin);
writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({
  grid: [GW, GH], cellKm: STEP * KM, sizeKm: [cw * KM, ch * KM], heightScale: 20,
  // lng/lat → world km: mercator pixel at z11 (256 px tiles), minus origin, times kmPerPx
  mercator: { world: 256 * 2048, originPx: [X0 * 256 + pcx, Y0 * 256 + pcy], kmPerPx: KM },
  sun: SUN,
  things: Object.fromEntries(names.map((k) => [k, T[k].length])),
}));
console.log(Object.fromEntries(names.map((k) => [k, T[k].length])), 'total', total);
